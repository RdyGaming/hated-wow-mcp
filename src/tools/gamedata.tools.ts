import { z } from "zod";

import {
  loadAtlas,
  loadFiles,
  renderAtlasEntry,
  renderFileEntry,
  searchAtlas,
  searchFiles,
} from "../gamedata/files.js";
import {
  BUNDLED_DIR,
  cacheRoot,
  cacheRootReason,
  type CacheRootReason,
} from "../paths.js";
import { FLAVOR_IDS, flavorForIndexKey, resolveFlavor, syncCommand } from "../config.js";
import { startSync } from "../sync/bootstrap.js";
import { STEPS, logPath, readState, syncProgress, type Step } from "../sync/state.js";
import { READ_ONLY, STALE_AFTER_DAYS, ageInDays, cap, text, type ToolDef } from "./shared.js";

/** "  (12 days old)", flagged once it is old enough to be worth doubting. */
function age(generatedAt: string): string {
  const days = ageInDays(generatedAt);
  if (days === null) return "";
  if (days < STALE_AFTER_DAYS) return `  (${days} day${days === 1 ? "" : "s"} old)`;
  return `  (${days} days old — STALE, re-sync recommended)`;
}

/** Why the synced data landed where it did, in words a user can act on. */
const CACHE_ROOT_REASONS: Record<CacheRootReason, string> = {
  env: "set by WOW_MCP_DATA_DIR",
  checkout: "git checkout — data kept beside the source",
  legacy: "existing sync found in the package directory",
  cache: "OS cache directory",
};

export const gameDataTools: ToolDef[] = [
  {
    name: "wow_file_search",
    dataset: "gamedata",
    config: {
      title: "Look up game files and FileDataIDs",
      annotations: READ_ONLY,
      description:
        "Find game art and asset files by name, and get the FileDataID and texture " +
        "path an addon needs to reference them. Covers every interface texture and " +
        "icon (and models and maps when the full index is synced). A numeric query " +
        "is treated as a FileDataID and resolved back to its path. Use this " +
        "whenever writing SetTexture, SetNormalTexture or SetModel.",
      inputSchema: {
        query: z
          .string()
          .describe("File name fragment, or a numeric FileDataID to resolve."),
        under: z
          .string()
          .optional()
          .describe("Restrict to a path prefix, e.g. interface/icons/ or interface/buttons/."),
        ext: z.string().optional().describe("Restrict by extension, e.g. blp or m2."),
        includeNonInterface: z
          .boolean()
          .optional()
          .describe("Search beyond interface/** — models, maps, sounds. Requires the full index."),
        limit: z.number().int().min(1).max(200).optional(),
      },
    },
    handler: async ({ query, under, ext, includeNonInterface, limit }) => {
      const files = loadFiles();

      if (includeNonInterface && !files.hasFull) {
        return text(
          "The full file index is not built — only interface/** is available.\n\n" +
            `Run \`${syncCommand("game-data", "--full")}\` to index models, maps and sounds ` +
            "as well (this makes the index considerably larger).",
        );
      }

      const hits = searchFiles(files, query as string, {
        ...(under ? { under: under as string } : {}),
        ...(ext ? { ext: ext as string } : {}),
        ...(includeNonInterface !== undefined
          ? { includeNonInterface: includeNonInterface as boolean }
          : {}),
        limit: (limit as number) ?? 30,
      });

      if (hits.length === 0) {
        return text(
          `No file matching "${query}".\n\n` +
            `The index holds ${files.raw.counts.interface} interface files ` +
            `(${files.raw.counts.icons} icons)` +
            (files.hasFull ? " plus the full listfile" : "") +
            ". Try a shorter fragment, or drop the `under` filter.",
        );
      }

      return text(
        cap(
          `${hits.length} file(s) matching "${query}":\n\n` +
            hits.map(renderFileEntry).join("\n\n"),
        ),
      );
    },
  },

  {
    name: "wow_icon_search",
    dataset: "gamedata",
    config: {
      title: "Find an icon texture",
      annotations: READ_ONLY,
      description:
        "Search the game's icon textures by name and return the path and FileDataID " +
        "for each. Icons follow a naming convention (spell_fire_*, inv_sword_*, " +
        "ability_warrior_*), so searching by theme works well. Use this to pick an " +
        "icon for a button, an addon compartment entry, or a .toc IconTexture.",
      inputSchema: {
        query: z.string().describe("Icon name fragment, e.g. fireball, sword, warrior."),
        limit: z.number().int().min(1).max(200).optional(),
      },
    },
    handler: async ({ query, limit }) => {
      const files = loadFiles();
      const hits = searchFiles(files, query as string, {
        under: "interface/icons/",
        limit: (limit as number) ?? 40,
      });

      if (hits.length === 0) {
        return text(
          `No icon matching "${query}" among ${files.raw.counts.icons} icons.`,
        );
      }

      const body = hits
        .map((h) => {
          const name = h.path.slice("interface/icons/".length).replace(/\.blp$/, "");
          return `  ${String(h.id).padStart(8)}  ${name}`;
        })
        .join("\n");

      return text(
        cap(
          `${hits.length} icon(s) matching "${query}":\n\n` +
            `  ${"FileDataID".padStart(8)}  name\n${body}\n\n` +
            "Use either form in Lua:\n" +
            `  button:SetNormalTexture(${hits[0]!.id})\n` +
            `  button:SetNormalTexture("Interface\\\\Icons\\\\${hits[0]!.path
              .slice("interface/icons/".length)
              .replace(/\.blp$/, "")}")`,
        ),
      );
    },
  },

  {
    name: "wow_atlas_search",
    dataset: "atlas",
    config: {
      title: "Find a texture atlas element",
      annotations: READ_ONLY,
      description:
        "Search the named texture atlas elements the UI uses with SetAtlas, the " +
        "modern way to reference Blizzard art, since an atlas name carries its own " +
        "size and coordinates. Returns dimensions, the sheet FileDataID and the " +
        "exact SetAtlas call. Prefer atlases over raw texture paths for UI art. " +
        "Atlases differ between clients, so name the flavor you are writing for: " +
        "an atlas that exists on retail may not exist on WoW Forever or Classic.",
      inputSchema: {
        query: z.string().describe("Atlas element name or fragment."),
        flavor: z.enum(FLAVOR_IDS).optional().describe("Game client. Defaults to retail."),
        limit: z.number().int().min(1).max(200).optional(),
      },
    },
    handler: async ({ query, flavor, limit }) => {
      const resolved = resolveFlavor(flavor as string | undefined);
      const hits = searchAtlas(query as string, (limit as number) ?? 30, resolved);
      const { raw } = loadAtlas(resolved);
      // Naming the client and build is what lets a reader tell whether this
      // answer is for the client they are writing against.
      const scope = `${resolved.label}, build ${raw.build}`;

      if (hits.length === 0) {
        return text(
          `No atlas element matching "${query}" among ${raw.counts.atlases} elements (${scope}).`,
        );
      }

      // The sheet path is only resolvable when the file index is present; the
      // atlas data is still useful without it.
      let files;
      try {
        files = loadFiles();
      } catch {
        files = undefined;
      }

      return text(
        cap(
          `${hits.length} atlas element(s) matching "${query}" (${scope}):\n\n` +
            hits.map((h) => renderAtlasEntry(h, files)).join("\n\n"),
        ),
      );
    },
  },

  {
    name: "wow_data_status",
    config: {
      title: "Show game data availability",
      annotations: READ_ONLY,
      description:
        "Report which game data sets are synced — the file/FileDataID index and the " +
        "texture atlas index — with counts and sync dates, the progress of any " +
        "background sync, and what to run for anything missing. Use this when a game data lookup returns nothing.",
      inputSchema: {},
    },
    handler: async () => {
      const lines: string[] = ["Game data sets", ""];

      const running = syncProgress();
      if (running) lines.push(`  ${running}`, "");
      for (const [step, problem] of Object.entries(readState().failed ?? {})) {
        lines.push(`  Last ${step} sync failed: ${problem}`, `    log: ${logPath()}`, "");
      }

      lines.push(
        "  Locations",
        `    bundled:  ${BUNDLED_DIR}`,
        `    synced:   ${cacheRoot()}  (${CACHE_ROOT_REASONS[cacheRootReason()]})`,
        "",
      );

      try {
        const files = loadFiles();
        lines.push(
          "  File index",
          `    synced:   ${files.raw.generatedAt}${age(files.raw.generatedAt)}`,
          `    source:   ${files.raw.source}`,
          `    contents: ${files.raw.counts.interface} interface files, ` +
            `${files.raw.counts.icons} icons, ${files.raw.counts.total} total known`,
          `    mode:     ${files.hasFull ? "full (models, maps, sounds indexed)" : "interface only"}`,
          "",
        );
      } catch (err) {
        lines.push("  File index: NOT BUILT", `    ${(err as Error).message}`, "");
      }

      // One atlas per client. Report the ones that are built, and only complain
      // about the default client's if it is missing: three "NOT BUILT" lines for
      // clients someone never asked about would bury the real one.
      const missing: string[] = [];
      let anyAtlas = false;
      for (const key of ["mainline", "classic", "vanilla", "forever"]) {
        const flavor = flavorForIndexKey(key)!;
        try {
          const atlas = loadAtlas(flavor);
          anyAtlas = true;
          lines.push(
            `  Atlas index: ${flavor.label}`,
            `    synced:   ${atlas.raw.generatedAt}${age(atlas.raw.generatedAt)}`,
            `    build:    ${atlas.raw.build}`,
            `    contents: ${atlas.raw.counts.atlases} elements across ${atlas.raw.counts.sheets} sheets`,
            "",
          );
        } catch {
          missing.push(key);
        }
      }
      if (!anyAtlas) {
        try {
          loadAtlas();
        } catch (err) {
          lines.push("  Atlas index: NOT BUILT", `    ${(err as Error).message}`, "");
        }
      } else if (missing.length) {
        lines.push(
          `  Atlas not built for: ${missing.join(", ")}`,
          `    Run \`${syncCommand("game-data", missing[0]!)}\` for one, or a bare sync for every installed client.`,
          "",
        );
      }

      return text(lines.join("\n"));
    },
  },

  {
    name: "wow_data_sync",
    config: {
      title: "Download or refresh game data",
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      description:
        "Download or refresh the synced data sets (Blizzard's UI source, the FileDataID " +
        "listfile and atlases, the exporter's table layouts) from their public mirrors, in " +
        "the background. Returns at once; wow_data_status shows progress. A first run starts " +
        "this by itself, so call it only when a data set is missing, stale after a patch, or " +
        "wanted for another client.",
      inputSchema: {
        what: z
          .enum(["all", ...STEPS])
          .optional()
          .describe("Which data set. Defaults to all of them."),
        flavor: z
          .enum(FLAVOR_IDS)
          .optional()
          .describe("Fetch for this client only. Defaults to your default client plus every installed one."),
      },
    },
    handler: async ({ what, flavor }) => {
      const steps: Step[] = !what || what === "all" ? [...STEPS] : [what as Step];
      const key = flavor ? resolveFlavor(flavor as string).apiIndex : undefined;
      // The exporter's table layouts are shared by every client.
      const started = startSync(steps, (step) => (key && step !== "model-data" ? [key] : []));
      return text(
        started
          ? `Started: ${steps.join(", ")}. A first download takes a few minutes, a refresh much less. ` +
              "wow_data_status shows progress, and tools use the new data as soon as it lands."
          : (syncProgress() ?? "A sync is already running. wow_data_status shows progress."),
      );
    },
  },
];
