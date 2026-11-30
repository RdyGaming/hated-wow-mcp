/**
 * Bridge to the headless model exporter (ported code, see THIRD_PARTY.md).
 *
 * The ported code is CommonJS under ./lib and is copied into dist by the build
 * (scripts/copy-lib.mjs). It reads the local install's CASC storage directly;
 * nothing is downloaded at run time.
 */

import { createReadStream, existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { createInterface } from "node:readline";

import { findInstallations, syncAdvice, type Installation } from "../config.js";
import { cacheRoot } from "../paths.js";

export interface ExportResult {
  path: string;
  type: "m2" | "wmo";
  name: string;
  files: { type: string; fileDataID: number; file: string }[];
}

export interface ItemHit {
  id: number;
  name: string;
  quality: number;
  itemLevel: number;
  requiredLevel: number;
  /** 0 none, 1 bind on pickup, 2 bind on equip, 3 bind on use, 4 quest. */
  binding: number;
  inventoryType: number;
  classID: number | null;
  subclassID: number | null;
  allowableClass: number;
  itemSet: number;
  /** True when the row came from the client's hotfix cache (new or changed after the build shipped). */
  hotfix: boolean;
  /** In the hotfix cache but not in the shipped game files: added after the build (all new WoW Forever items). */
  isNew: boolean;
}

export interface ItemQuery {
  query?: string;
  quality?: number;
  binding?: number;
  minLevel?: number;
  maxLevel?: number;
  inventoryType?: number;
  hotfixOnly?: boolean;
  newOnly?: boolean;
  limit?: number;
}

export interface ItemSearchResult {
  total: number;
  items: ItemHit[];
  known: number;
  hotfixCount: number;
  newCount: number;
  build: number | null;
  skipped: number;
}

/** The client's hotfix cache for an install: <flavor>/Cache/ADB/<locale>/DBCache.bin, enUS first. */
export function hotfixCachePath(install: Installation): string | null {
  const adb = join(install.flavorPath, "Cache", "ADB");
  if (!existsSync(adb)) return null;
  const locales = readdirSync(adb).sort((a, b) => (a === "enUS" ? -1 : b === "enUS" ? 1 : a.localeCompare(b)));
  for (const locale of locales) {
    const file = join(adb, locale, "DBCache.bin");
    if (existsSync(file)) return file;
  }
  return null;
}

export interface CreatureHit {
  id: number;
  name: string;
  displayID: number;
  fileDataID?: number;
  model?: string;
  /** Built from a player race model (most named NPCs). */
  humanoid: boolean;
}

interface Driver {
  open(opts: { gameRoot: string; listfileCsv: string; product?: string }): Promise<unknown>;
  exportModel(opts: {
    fileDataID: number;
    outDir: string;
    format?: string;
    animations?: boolean;
    splitGroups?: boolean;
  }): Promise<ExportResult>;
  exportTexture(spec: string | number, outDir: string): Promise<string>;
  searchMaps(query: string, limit?: number): Promise<{ id: number; directory: string; name: string }[]>;
  tileForPosition(x: number, y: number): { a: number; b: number };
  exportMap(opts: {
    mapId: number;
    directory: string;
    tiles: [number, number][];
    outDir: string;
    quality?: number;
    objects?: boolean;
  }): Promise<{ dir: string; files: string[] }>;
  searchCreatures(opts: { query: string; limit?: number }): Promise<CreatureHit[]>;
  searchItems(opts: ItemQuery & { cachePath?: string }): Promise<ItemSearchResult>;
  exportCreature(opts: {
    creatureId?: number;
    creatureIds?: number[];
    displayId?: number;
    outDir: string;
    format?: string;
    animations?: boolean;
    equipment?: boolean;
  }): Promise<ExportResult & {
    displayID: number;
    fileDataID: number;
    textures: number[];
    humanoid: boolean;
    attachments: { slot: number; attachment?: number; model: number; file?: string; bone?: string; position?: number[]; error?: string }[];
  }>;
}

const PRODUCT_BY_API: Record<string, string> = {
  mainline: "wow",
  forever: "wowf",
  classic: "wow_classic",
  vanilla: "wow_classic_era",
};

export const dataDir = (): string => join(cacheRoot(), "wowexport");
export const listfileCsv = (): string => join(cacheRoot(), ".cache", "community-listfile.csv");

/**
 * The table layouts are all there. Checks the newest additions (NPC gear, then
 * items), which data synced by an older version lacks, and the key file, which
 * the sync writes last.
 */
export function modelDataReady(): boolean {
  return [
    "dbd/ModelFileData.dbd",
    "dbd/NPCModelItemSlotDisplayInfo.dbd",
    "dbd/ItemSparse.dbd",
    "tact.json",
  ].every((file) => existsSync(join(dataDir(), file)));
}

export function setupProblem(): string | null {
  if (!existsSync(listfileCsv())) {
    return `The exporter needs the FileDataID listfile.\n\n${syncAdvice("game-data")}`;
  }
  if (!modelDataReady()) {
    return `The exporter needs the DBD table definitions.\n\n${syncAdvice("model-data")}`;
  }
  return null;
}

let driver: Driver | null = null;
let openKey = "";

function load(): Driver {
  if (driver) return driver;
  // constants.js reads this at require time.
  process.env.WOWEXPORT_DATA = dataDir();
  const require = createRequire(import.meta.url);
  driver = require("./lib/driver.js") as Driver;
  return driver;
}

export function pickInstall(flavorId?: string): Installation {
  const installs = findInstallations();
  if (installs.length === 0) {
    throw new Error("No World of Warcraft install found. Set WOW_INSTALL_PATH.");
  }
  if (!flavorId) return installs[0]!;
  const hit = installs.find((i) => i.flavor.id === flavorId || i.flavor.apiIndex === flavorId);
  if (!hit) {
    throw new Error(
      `No install for "${flavorId}". Found: ${installs.map((i) => i.flavor.id).join(", ")}`,
    );
  }
  return hit;
}

/** Opens (once per client) the local CASC storage and returns the driver. */
export async function openDriver(flavorId?: string, product?: string): Promise<Driver> {
  const d = load();
  const install = pickInstall(flavorId);
  const prod = product ?? PRODUCT_BY_API[install.flavor.apiIndex];
  const key = `${install.root}|${prod}`;
  if (key !== openKey) {
    await d.open({
      gameRoot: install.root,
      listfileCsv: listfileCsv(),
      ...(prod ? { product: prod } : {}),
    });
    openKey = key;
  }
  return d;
}

// ---------------------------------------------------------------------------
// Model search (listfile only, no CASC needed)
// ---------------------------------------------------------------------------

export interface ModelEntry {
  id: number;
  path: string;
}

// WMO group/LOD parts, same filter the exporter applies.
const WMO_PART = /(_\d\d\d_)|(_\d\d\d.wmo$)|(lod\d.wmo$)/;

let models: ModelEntry[] | null = null;

/** Drops what is in memory, so the next search reads what a sync just wrote. */
export function resetModelCache(): void {
  models = null;
}

export async function loadModels(): Promise<ModelEntry[]> {
  if (models) return models;
  const out: ModelEntry[] = [];
  const rl = createInterface({ input: createReadStream(listfileCsv()), crlfDelay: Infinity });
  for await (const line of rl) {
    const sep = line.indexOf(";");
    if (sep < 1) continue;
    const path = line.slice(sep + 1).toLowerCase();
    if (path.endsWith(".m2") || (path.endsWith(".wmo") && !WMO_PART.test(path))) {
      out.push({ id: Number(line.slice(0, sep)), path });
    }
  }
  models = out;
  return out;
}

export function searchModels(
  list: ModelEntry[],
  query: string,
  kind: string,
  limit: number,
): ModelEntry[] {
  const q = query.toLowerCase().replace(/\\/g, "/").trim();
  const ext = kind === "m2" || kind === "wmo" ? `.${kind}` : "";
  const numeric = /^\d+$/.test(q) ? Number(q) : null;
  const terms = q.split(/\s+/).filter(Boolean);
  const hits: { e: ModelEntry; score: number }[] = [];
  for (const e of list) {
    if (ext && !e.path.endsWith(ext)) continue;
    if (numeric !== null) {
      if (e.id === numeric) hits.push({ e, score: 1000 });
      continue;
    }
    if (!terms.every((t) => e.path.includes(t))) continue;
    const base = e.path.slice(e.path.lastIndexOf("/") + 1);
    const exact = base === q || base.replace(/\.\w+$/, "") === q;
    hits.push({ e, score: (exact ? 100 : 0) - e.path.length });
  }
  return hits
    .sort((a, b) => b.score - a.score || a.e.path.localeCompare(b.e.path))
    .slice(0, limit)
    .map((h) => h.e);
}

/** Resolve a FileDataID or listfile path to an id. */
export async function resolveModel(spec: string | number): Promise<number | null> {
  const s = String(spec).trim();
  if (/^\d+$/.test(s)) return Number(s);
  const q = s.toLowerCase().replace(/\\/g, "/");
  const list = await loadModels();
  return list.find((e) => e.path === q)?.id ?? null;
}
