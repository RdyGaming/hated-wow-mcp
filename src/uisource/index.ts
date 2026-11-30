import { existsSync, readFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";

import { DATA_PATHS, dataMissingMessage, syncAdvice, type Flavor } from "../config.js";

export interface UiFile {
  path: string;
  pkg: string;
  ext: "lua" | "xml" | "toc";
  lines: number;
  bytes: number;
}

export interface UiTemplate {
  name: string;
  type: string;
  inherits: string[];
  mixin: string[];
  file: string;
  line: number;
}

export interface UiMixin {
  name: string;
  composedFrom: string[];
  methods: string[];
  file: string;
  line: number;
}

export interface UiCVar {
  name: string;
  /** How many times Blizzard's own code touches it. */
  refs: number;
  /** The busiest files that touch it, most references first. */
  files: string[];
  /** Accessors used on it — GetCVarBool implies a boolean, and so on. */
  accessors: string[];
  /** From `Settings.VarType.*` when the options UI registers it. */
  varType?: string;
  /**
   * GlobalString *key* for the options-UI label — not the text. The localized
   * string lives in the client, not in the source export, so the key is as far
   * as this can honestly go. In game, `_G[key]` gives the player-visible label.
   */
  labelKey?: string;
  /** GlobalString key for the options-UI tooltip. Same caveat as labelKey. */
  tooltipKey?: string;
}

export interface UiSourceIndex {
  flavor: string;
  branch: string;
  commit: string;
  generatedAt: string;
  checkoutDir: string;
  counts: Record<string, number>;
  packages: string[];
  files: UiFile[];
  templates: UiTemplate[];
  mixins: UiMixin[];
  globalStrings: Record<string, string>;
  /** Added in 0.3.0 — absent in indexes built by an older sync. */
  cvars?: UiCVar[];
}

export interface LoadedUiSource {
  raw: UiSourceIndex;
  byTemplate: Map<string, UiTemplate>;
  byMixin: Map<string, UiMixin>;
  byPath: Map<string, UiFile>;
  /** Template name -> templates that inherit from it. */
  inheritedBy: Map<string, string[]>;
}

let cache: Record<string, LoadedUiSource> | null = null;

/** Drops what is in memory, so the next lookup reads what a sync just wrote. */
export function resetUiSourceCache(): void {
  cache = null;
}

function loadAll(): Record<string, UiSourceIndex> {
  if (!existsSync(DATA_PATHS.uiSource)) throw new Error(dataMissingMessage("Blizzard UI source", "ui-source"));
  const all = JSON.parse(readFileSync(DATA_PATHS.uiSource, "utf8")) as Record<
    string,
    UiSourceIndex
  >;

  // `checkoutDir` is an absolute path baked in at sync time. It goes stale if
  // the index outlives the machine that built it — a moved cache directory, or
  // an index restored from elsewhere. The checkout always sits beside the index
  // it describes, so fall back to that rather than failing every file read.
  for (const raw of Object.values(all)) {
    if (!raw.checkoutDir || !existsSync(raw.checkoutDir)) {
      raw.checkoutDir = join(DATA_PATHS.uiCheckout, raw.branch);
    }
  }

  return all;
}

export function loadUiSource(flavor: Flavor): LoadedUiSource {
  if (!cache) {
    const all = loadAll();
    cache = {};
    for (const [key, raw] of Object.entries(all)) {
      const byTemplate = new Map<string, UiTemplate>();
      const inheritedBy = new Map<string, string[]>();
      for (const t of raw.templates) {
        byTemplate.set(t.name.toLowerCase(), t);
        for (const parent of t.inherits) {
          const list = inheritedBy.get(parent.toLowerCase()) ?? [];
          list.push(t.name);
          inheritedBy.set(parent.toLowerCase(), list);
        }
      }
      cache[key] = {
        raw,
        byTemplate,
        byMixin: new Map(raw.mixins.map((m) => [m.name.toLowerCase(), m])),
        byPath: new Map(raw.files.map((f) => [f.path.toLowerCase(), f])),
        inheritedBy,
      };
    }
  }

  // The Classic progression flavors share the `classic` index the same way the
  // API index does; Classic Era and WoW Forever each have their own.
  const key = flavor.apiIndex;
  const loaded = cache[key];
  if (!loaded) {
    // This used to fall back to the retail index, which answered a Classic or
    // WoW Forever question with retail Lua and templates that may not exist
    // there, with nothing to say it had. That is the confident-but-wrong answer
    // this server exists to prevent, so say what is missing and how to get it.
    throw new Error(
      `The Blizzard UI source for ${flavor.label} has not been synced.\n\n` +
        `${syncAdvice("ui-source", key)}\n` +
        `Synced so far: ${Object.keys(cache).join(", ") || "nothing"}.`,
    );
  }
  return loaded;
}

/**
 * When the UI source index was built, or undefined if it is not synced. Never
 * throws: this exists to annotate answers, and failing to annotate must not
 * turn a working answer into an error.
 */
export function loadUiSourceGeneratedAt(flavor?: Flavor): string | undefined {
  try {
    const all = loadAll();
    // Age is per flavor: a stale Classic index must not flag fresh retail
    // answers, or the reverse. With no flavor, report the oldest.
    if (flavor) return all[flavor.apiIndex]?.generatedAt;
    return Object.values(all)
      .map((i) => i.generatedAt)
      .sort()[0];
  } catch {
    return undefined;
  }
}

const MAX_SUGGESTIONS = 5;

/**
 * Paths that a wrong or partial `relPath` most likely meant. A bare filename
 * like `UIParent.lua` is the common mistake, since callers know the file's name
 * but not which addon folder it lives in. Matches are ranked: same path apart
 * from case, then a path that ends with what was given, then the same filename.
 */
function suggestUiFiles(source: LoadedUiSource, relPath: string): string[] {
  const wanted = relPath
    .replace(/\\/g, "/")
    .replace(/^(\.\/)+/, "")
    .replace(/^\/+/, "")
    .toLowerCase();
  if (!wanted) return [];
  const base = wanted.slice(wanted.lastIndexOf("/") + 1);

  const exact = source.byPath.get(wanted);
  const ranked: string[] = exact ? [exact.path] : [];
  const suffix: string[] = [];
  const sameName: string[] = [];
  for (const f of source.raw.files) {
    const p = f.path.toLowerCase();
    if (p === wanted) continue;
    if (p.endsWith("/" + wanted)) suffix.push(f.path);
    else if (p.slice(p.lastIndexOf("/") + 1) === base) sameName.push(f.path);
  }
  return [...ranked, ...suffix, ...sameName];
}

/**
 * Reads a file out of the synced checkout. Paths are resolved against the
 * checkout root and verified to stay inside it, so a crafted `..` path in a
 * tool argument cannot read arbitrary files from the host.
 */
export function readUiFile(
  source: LoadedUiSource,
  relPath: string,
): { path: string; content: string } {
  const root = resolve(source.raw.checkoutDir);
  const target = resolve(join(root, relPath));

  if (target !== root && !target.startsWith(root + sep)) {
    throw new Error(`Refusing to read outside the UI source checkout: ${relPath}`);
  }
  if (!existsSync(target)) {
    const matches = suggestUiFiles(source, relPath);
    const shown = matches.slice(0, MAX_SUGGESTIONS);
    const more = matches.length - shown.length;
    throw new Error(
      `"${relPath}" is not in the synced UI source.\n\n` +
        (shown.length > 0
          ? `Did you mean:\n${shown.map((p) => `  ${p}`).join("\n")}` +
            (more > 0 ? `\n  ...and ${more} more` : "")
          : "Paths start with Interface/AddOns/. Use wow_ui_grep or " +
            "wow_ui_template_search to find the file's path."),
    );
  }

  return { path: relPath, content: readFileSync(target, "utf8") };
}
