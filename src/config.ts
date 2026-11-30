import { resolve } from "node:path";

import { BUNDLED_DIR, cacheRoot, isCheckout } from "./paths.js";
import { readState, syncProgress, type Step } from "./sync/state.js";

/** Where the bundled API index, XSD and manifest live. */
export const DATA_DIR = BUNDLED_DIR;

// ---------------------------------------------------------------------------
// Game flavors
// ---------------------------------------------------------------------------

/**
 * A "flavor" is one shipped WoW client. Addon authors care about three things
 * that differ per flavor: the Interface number that goes in the .toc, the .toc
 * filename suffix the client looks for, and which API index describes it.
 *
 * `apiIndex` deliberately maps several flavors onto the same index — Blizzard
 * only publishes generated documentation for the clients that are actually
 * running (retail, the current Classic progression client, Classic Era, and
 * WoW Forever), so the older progression flavors reuse the nearest index.
 * WoW Forever does not share one: it is built on the retail codebase, so
 * reusing a Classic index would describe the wrong API surface.
 */
export interface Flavor {
  id: string;
  label: string;
  /** Current Interface number for the .toc `## Interface:` directive. */
  interfaceVersion: number;
  /** Filename suffix, e.g. `MyAddon_Mainline.toc`. Empty for the base .toc. */
  tocSuffix: string;
  /** Additional suffixes the client also accepts for this flavor. */
  altTocSuffixes: string[];
  /** Which bundled api-*.json describes this client. */
  apiIndex: "mainline" | "classic" | "vanilla" | "forever";
}

export const FLAVORS: Record<string, Flavor> = {
  mainline: {
    id: "mainline",
    label: "Retail (Midnight)",
    interfaceVersion: 120105,
    tocSuffix: "_Mainline",
    altTocSuffixes: ["_Standard"],
    apiIndex: "mainline",
  },
  mists: {
    id: "mists",
    label: "Mists of Pandaria Classic",
    interfaceVersion: 50504,
    tocSuffix: "_Mists",
    altTocSuffixes: ["_Classic"],
    apiIndex: "classic",
  },
  cata: {
    id: "cata",
    label: "Cataclysm Classic",
    interfaceVersion: 40402,
    tocSuffix: "_Cata",
    altTocSuffixes: ["_Classic"],
    apiIndex: "classic",
  },
  wrath: {
    id: "wrath",
    label: "Wrath Classic / Titan Reforged",
    interfaceVersion: 38002,
    tocSuffix: "_Wrath",
    altTocSuffixes: ["_Classic", "-WOTLKC"],
    apiIndex: "classic",
  },
  tbc: {
    id: "tbc",
    label: "Burning Crusade Classic",
    interfaceVersion: 20506,
    tocSuffix: "_TBC",
    altTocSuffixes: ["_Classic", "-BCC"],
    apiIndex: "classic",
  },
  vanilla: {
    id: "vanilla",
    label: "Classic Era / Anniversary",
    interfaceVersion: 11509,
    tocSuffix: "_Vanilla",
    altTocSuffixes: ["_Classic"],
    apiIndex: "vanilla",
  },
  // Blizzard's internal game type for this client is "camelot". It is built on
  // the retail (Mainline) codebase with Camelot overrides, not on the Classic
  // one, so it has its own API index rather than sharing `classic` or
  // `vanilla`. There is deliberately no filename suffix: Blizzard's own addons
  // gate on `[AllowLoadGameType camelot]` inline, and no `_Camelot.toc` exists.
  forever: {
    id: "forever",
    label: "WoW Forever (Camelot)",
    interfaceVersion: 16001,
    tocSuffix: "",
    altTocSuffixes: [],
    apiIndex: "forever",
  },
};

export type FlavorId = keyof typeof FLAVORS;

export const FLAVOR_IDS = Object.keys(FLAVORS) as [string, ...string[]];

export function resolveFlavor(id?: string): Flavor {
  const key = (id || process.env.WOW_DEFAULT_FLAVOR?.trim() || "mainline").toLowerCase();
  const flavor = FLAVORS[key];
  if (!flavor) {
    throw new Error(
      `Unknown flavor "${id}". Expected one of: ${Object.keys(FLAVORS).join(", ")}`,
    );
  }
  return flavor;
}

/**
 * Interface number -> flavor, used to tell a .toc author that the Interface
 * they wrote does not match the suffix on the filename.
 */
export function flavorForInterface(version: number): Flavor | undefined {
  // Interface numbers encode the patch: 120007 -> 12.0.7, 11509 -> 1.15.9.
  // Matching on the major version is what survives weekly patch bumps.
  const major = Math.floor(version / 10000);
  const sameMajor = Object.values(FLAVORS).filter(
    (f) => Math.floor(f.interfaceVersion / 10000) === major,
  );

  // Classic Era (1.15.x) and WoW Forever (1.60.x) are both major 1, so the
  // major alone cannot tell them apart. Nearest wins: 16001 is Forever, 11508
  // is Era. A first-match `find` here would judge every Forever addon against
  // Era's number and call it out of date.
  return sameMajor.sort(
    (a, b) =>
      Math.abs(version - a.interfaceVersion) - Math.abs(version - b.interfaceVersion),
  )[0];
}

// ---------------------------------------------------------------------------
// Local WoW installation
// ---------------------------------------------------------------------------

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Directory name under the WoW install root for each flavor. */
const INSTALL_DIRS: Record<string, string> = {
  mainline: "_retail_",
  vanilla: "_classic_era_",
  mists: "_classic_",
  cata: "_classic_",
  wrath: "_classic_",
  tbc: "_classic_",
  forever: "_forever_",
};

/** Places a stock WoW install lands, in the order we should try them. */
const DEFAULT_INSTALL_ROOTS = [
  "C:\\Program Files (x86)\\World of Warcraft",
  "C:\\Program Files\\World of Warcraft",
  "C:\\World of Warcraft",
  "D:\\World of Warcraft",
  "D:\\Games\\World of Warcraft",
  "/Applications/World of Warcraft",
];

export interface Installation {
  root: string;
  flavor: Flavor;
  /** `<root>/<flavor dir>` */
  flavorPath: string;
  addonsPath: string;
  /** Build number read from the flavor's .build.info / Build.txt, if present. */
  build?: string;
}

/**
 * Locates the WoW install. WOW_INSTALL_PATH wins; otherwise we probe the
 * standard locations. Returning every flavor found (rather than just one) lets
 * a tool target the client the user is actually working against.
 */
export function findInstallations(): Installation[] {
  const explicit = process.env.WOW_INSTALL_PATH?.trim();
  const roots = explicit ? [explicit] : DEFAULT_INSTALL_ROOTS;
  const found: Installation[] = [];

  for (const root of roots) {
    if (!existsSync(root)) continue;
    for (const [flavorId, dir] of Object.entries(INSTALL_DIRS)) {
      const flavorPath = join(root, dir);
      const addonsPath = join(flavorPath, "Interface", "AddOns");
      if (!existsSync(addonsPath)) continue;
      // Several Classic flavors share `_classic_`; only report the first hit.
      if (found.some((f) => f.flavorPath === flavorPath)) continue;
      found.push({
        root,
        flavor: FLAVORS[flavorId]!,
        flavorPath,
        addonsPath,
        ...(readBuild(root, dir) ? { build: readBuild(root, dir)! } : {}),
      });
    }
    if (found.length > 0 && !explicit) break;
  }

  return found;
}

/**
 * Which UI source indexes a bare `sync ui-source` should build.
 *
 * The default flavor's index always, because every tool answers for it when a
 * call names no client. Then one for each client found installed, so a machine
 * with `_forever_` gets WoW Forever without anyone remembering `-- forever`.
 * Indexing every flavor unconditionally would hand each retail-only developer a
 * second ~46MB checkout they will never query, which is why this follows the
 * installs instead.
 *
 * Returns index keys (`mainline`, `classic`, `vanilla`, `forever`), retail
 * first, without duplicates. Several Classic flavors share `_classic_`, so they
 * collapse to one `classic` key.
 */
export function defaultSyncIndexes(): { keys: string[]; installed: string[] } {
  let defaultKey: string = "mainline";
  try {
    defaultKey = resolveFlavor().apiIndex;
  } catch {
    // A bad WOW_DEFAULT_FLAVOR should not stop a sync; fall back to retail.
  }

  const installed = [...new Set(findInstallations().map((i) => i.flavor.apiIndex))];
  const keys = [...new Set([defaultKey, ...installed])];
  // Retail first when present, so the log and the index read in a stable order.
  keys.sort((a, b) => (a === "mainline" ? -1 : b === "mainline" ? 1 : 0));
  return { keys, installed };
}

/** Reads the installed build number out of `.build.info` in the install root. */
function readBuild(root: string, flavorDir: string): string | undefined {
  try {
    const info = readFileSync(join(root, ".build.info"), "utf8");
    const lines = info.split(/\r?\n/).filter(Boolean);
    const header = lines[0]!.split("|").map((h) => h.split("!")[0]!);
    const versionCol = header.indexOf("Version");
    const productCol = header.indexOf("Product");
    if (versionCol === -1) return undefined;

    // `.build.info` lists every installed product; match the one whose
    // product tag corresponds to this flavor directory.
    const wanted =
      flavorDir === "_retail_"
        ? "wow"
        : flavorDir === "_classic_era_"
          ? "wow_classic_era"
          : flavorDir === "_forever_"
            ? "wowf"
            : "wow_classic";
    for (const line of lines.slice(1)) {
      const cols = line.split("|");
      if (productCol === -1 || cols[productCol] === wanted) return cols[versionCol];
    }
  } catch {
    /* No .build.info is normal for some installs. */
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Addon workspace
// ---------------------------------------------------------------------------

/**
 * Root the addon file tools are confined to. Prefers WOW_ADDON_PATH, then the
 * AddOns folder of a detected install, so the common case needs no config.
 */
export function addonRoot(): string | null {
  const explicit = process.env.WOW_ADDON_PATH?.trim();
  if (explicit) return resolve(explicit);
  const install = findInstallations()[0];
  return install ? install.addonsPath : null;
}

/** Lists addon folder names under the resolved addon root. */
export function listAddons(): string[] {
  const root = addonRoot();
  if (!root || !existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("."))
    .map((e) => e.name)
    .sort();
}

// ---------------------------------------------------------------------------
// Bundled data paths
// ---------------------------------------------------------------------------

/**
 * The first three ship inside the package and are read-only. The rest are
 * built by the sync scripts, so they resolve through `cacheRoot()` — a getter,
 * not a constant, because the location depends on environment that can change
 * between import time and first use. See src/paths.ts for the layout.
 */
export const DATA_PATHS = {
  apiIndex: (index: string) => join(DATA_DIR, `api-${index}.json`),
  uiSchema: join(DATA_DIR, "ui.xsd"),
  manifest: join(DATA_DIR, "manifest.json"),
  get uiSource() {
    return join(cacheRoot(), "uisource-index.json");
  },
  get uiCheckout() {
    return join(cacheRoot(), "uisource");
  },
  get files() {
    return join(cacheRoot(), "files-index.json");
  },
  /**
   * One atlas file per client, since each client has different atlases. Retail
   * keeps the original name, so an index synced before this existed is still
   * found rather than orphaned.
   */
  atlasFor: (indexKey: string) =>
    join(cacheRoot(), indexKey === "mainline" ? "atlas-index.json" : `atlas-index-${indexKey}.json`),
} as const;

/** A flavor that uses the given index key: `classic` is shared by four of them. */
export function flavorForIndexKey(indexKey: string): Flavor | undefined {
  return Object.values(FLAVORS).find((f) => f.apiIndex === indexKey);
}

/**
 * `sync` is the sync's name — `ui-source`, `game-data`, `api`. The command we
 * suggest depends on how the server was installed: a clone has package scripts
 * to run, an installed copy does not and has to go through the bin.
 *
 * This keys off whether there is a checkout, not off where the cache landed.
 * Those usually agree, but an installed copy that sets WOW_MCP_DATA_DIR — which
 * the README recommends for putting the data on another drive — would otherwise
 * be told to run a package script it does not have.
 */
/**
 * What to tell someone whose *bundled* data will not load. The API indexes and
 * the XSD ship inside the package, so failing to read one means a damaged
 * install rather than a missing sync — and only a checkout can regenerate them.
 */
export function bundledDataMessage(): string {
  return isCheckout()
    ? "Run `npm run sync-api` to rebuild it."
    : "Reinstall the package: `npm install hated-wow-mcp@latest`.";
}

export function syncCommand(sync: string, args = ""): string {
  const tail = args ? ` -- ${args}` : "";
  return isCheckout()
    ? `npm run sync-${sync}${tail}`
    : `npx -y hated-wow-mcp sync ${sync}${tail}`;
}

/**
 * Appended wherever a tool tells someone to run a sync. The reader is often an
 * AI assistant, and a chat-only client has no shell to run it in. Without this
 * it either gives up or asks the user something vague.
 */
export const RUN_IT_YOURSELF =
  "If you cannot run commands, call the wow_data_sync tool instead, then try again in a minute or two.";

/**
 * How to get a data set that is not there: wait, when the background sync is
 * already fetching it, otherwise the command to run and why it failed last time.
 */
export function syncAdvice(sync: string, args = ""): string {
  const running = syncProgress();
  if (running) {
    return `${running}\nThere is nothing to run. Try again in a minute or two; wow_data_status shows progress.`;
  }
  const problem = readState().failed?.[sync as Step];
  return [
    `Run \`${syncCommand(sync, args)}\` to fetch and index it.`,
    RUN_IT_YOURSELF,
    ...(problem ? [`The last automatic attempt failed: ${problem}`] : []),
  ].join("\n");
}

export function dataMissingMessage(what: string, sync: string): string {
  return [
    `The ${what} data set has not been built yet.`,
    "",
    syncAdvice(sync),
    "The sync downloads from public mirrors and needs outbound network access.",
    "",
    `It will be written to ${cacheRoot()}`,
  ].join("\n");
}
