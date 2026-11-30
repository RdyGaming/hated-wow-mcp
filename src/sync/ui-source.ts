#!/usr/bin/env node
/**
 * Clones Blizzard's shipped interface source and builds a symbol index of it.
 *
 * This is the "how does Blizzard actually do it" corpus: every XML template an
 * addon can inherit, every mixin it can reuse, and the full Lua/XML of the 348
 * Blizzard_* packages that ship with the client.
 *
 * Source: Gethe/wow-ui-source, an automated export of the interface files
 * Blizzard publishes with each patch.
 *
 * Usage:
 *   npm run sync-ui-source              # retail
 *   npm run sync-ui-source -- classic   # a specific flavor
 */

import { execFileSync } from "node:child_process";
import {
  createWriteStream,
  existsSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { mkdir } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { defaultSyncIndexes } from "../config.js";
import { cacheRoot } from "../paths.js";
import { writeAtomic } from "./state.js";

// A ~48MB checkout plus its index — writable cache root, not the package.
const DATA_DIR = cacheRoot();
const CHECKOUT_DIR = resolve(DATA_DIR, "uisource");

const REPO = "https://github.com/Gethe/wow-ui-source.git";

/** Flavor -> upstream branch. Matches FLAVOR_BRANCHES in sync-wow-data.ts. */
const BRANCHES: Record<string, string> = {
  mainline: "live",
  classic: "classic",
  vanilla: "classic_era",
  // WoW Forever (Camelot). Built on the retail codebase, so it needs its own
  // index; see FLAVORS.forever in config.ts.
  forever: "forever",
};

// ---------------------------------------------------------------------------
// Checkout
// ---------------------------------------------------------------------------

/**
 * Blizzard ships filenames long enough that a checkout blows past Windows'
 * 260-character MAX_PATH once the clone sits more than ~150 characters deep
 * (`Blizzard_ProfessionsCustomerOrdersRecipeCategoryList.lua` alone is 108).
 * Git then reports "Clone succeeded, but checkout failed", which is fatal here
 * but reads like a warning. `-c` scopes this to our own invocations rather than
 * writing to the user's global git config; it is a no-op off Windows.
 */
const GIT_OPTS = ["-c", "core.longpaths=true"];

function git(args: string[], cwd: string): string {
  return execFileSync("git", [...GIT_OPTS, ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
}

function hasGit(): boolean {
  try {
    execFileSync("git", ["--version"], { stdio: "ignore", windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * The same tree without git: GitHub's tarball, unpacked with the `tar` that
 * ships with Windows 10+, macOS and Linux. Named by full path on Windows so a
 * GNU tar earlier on PATH, which reads `C:` as a remote host, is not picked up.
 */
async function downloadTarball(branch: string, dest: string): Promise<void> {
  const url = `https://codeload.github.com/Gethe/wow-ui-source/tar.gz/refs/heads/${branch}`;
  process.stderr.write(`[${branch}] git not found, fetching ${url}\n`);
  const res = await fetch(url, { headers: { "user-agent": "wow-mcp-server/sync" } });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} fetching ${url}`);

  const archive = `${dest}.tar.gz`;
  const tar =
    process.platform === "win32"
      ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe")
      : "tar";
  try {
    await pipeline(Readable.fromWeb(res.body as never), createWriteStream(archive));
    await mkdir(dest, { recursive: true });
    execFileSync(tar, ["-xzf", archive, "-C", dest, "--strip-components", "1"], {
      stdio: ["ignore", "ignore", "pipe"],
      windowsHide: true,
    });
  } finally {
    rmSync(archive, { force: true });
  }
}

/**
 * Clones at depth 1, or fast-forwards an existing checkout. Shallow is
 * deliberate: the history of this mirror is large and nothing here needs it.
 * A fresh copy is built beside the target and renamed into place, so one that
 * is interrupted never looks like a finished checkout.
 */
async function ensureCheckout(branch: string): Promise<string> {
  const dir = join(CHECKOUT_DIR, branch);

  const gitAvailable = hasGit();

  if (gitAvailable && existsSync(join(dir, ".git"))) {
    process.stderr.write(`[${branch}] updating existing checkout…\n`);
    try {
      git(["fetch", "--depth", "1", "origin", branch], dir);
      git(["reset", "--hard", `origin/${branch}`], dir);
      return dir;
    } catch (err) {
      process.stderr.write(
        `[${branch}] update failed (${(err as Error).message.split("\n")[0]}); re-cloning\n`,
      );
    }
  }

  // Named per process: a git orphaned by a hard kill may still be writing to the
  // last one, and Windows will not delete files another process has open.
  const partial = `${dir}.${process.pid}.partial`;
  for (const entry of readdirSync(CHECKOUT_DIR)) {
    if (!entry.startsWith(`${branch}.`) || !entry.includes(".partial")) continue;
    try {
      rmSync(join(CHECKOUT_DIR, entry), { recursive: true, force: true });
    } catch {
      /* Still in use; a later sync clears it. */
    }
  }
  if (gitAvailable) {
    process.stderr.write(`[${branch}] cloning ${REPO}…\n`);
    // Captured, not inherited: in a live server the real stdout is the MCP
    // transport, and a worker thread's children would inherit it.
    git(["clone", "--depth", "1", "--branch", branch, REPO, partial], CHECKOUT_DIR);
  } else {
    await downloadTarball(branch, partial);
  }
  rmSync(dir, { recursive: true, force: true });
  renameSync(partial, dir);
  return dir;
}

// ---------------------------------------------------------------------------
// Indexing
// ---------------------------------------------------------------------------

export interface UiFile {
  /** Path relative to the checkout root, forward-slashed. */
  path: string;
  /** Owning Blizzard_* package, or "" for files outside AddOns. */
  pkg: string;
  ext: "lua" | "xml" | "toc";
  lines: number;
  bytes: number;
}

export interface UiTemplate {
  name: string;
  /** Element type: Frame, Button, CheckButton, Texture, … */
  type: string;
  inherits: string[];
  mixin: string[];
  file: string;
  line: number;
}

export interface UiMixin {
  name: string;
  /** Mixins this one is composed from, via CreateFromMixins. */
  composedFrom: string[];
  methods: string[];
  file: string;
  line: number;
}

export interface UiCVar {
  name: string;
  /** How many times Blizzard's own code touches it. */
  refs: number;
  /** Files that touch it, most references first. */
  files: string[];
  /** Accessors used on it — GetCVarBool implies a boolean, and so on. */
  accessors: string[];
  /** From `Settings.VarType.*` when the options UI registers it. */
  varType?: string;
  /** GlobalString key for the options-UI label, when there is one. */
  labelKey?: string;
  /** GlobalString key for the options-UI tooltip, when there is one. */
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
  /** Global strings from GlobalStrings-style files: NAME -> localized text. */
  globalStrings: Record<string, string>;
  /** CVars Blizzard's own UI reads or writes. Added in 0.3.0. */
  cvars: UiCVar[];
}

function walk(dir: string, root: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, root, out);
    else if (/\.(lua|xml|toc)$/i.test(entry.name)) out.push(full);
  }
}

/** `Interface/AddOns/Blizzard_Foo/Bar.lua` -> `Blizzard_Foo`. */
function packageOf(relPath: string): string {
  const parts = relPath.split("/");
  const i = parts.indexOf("AddOns");
  return i !== -1 && parts[i + 1] ? parts[i + 1]! : "";
}

/**
 * Extracts virtual (inheritable) templates from a UI XML file.
 *
 * Only `virtual="true"` elements are indexed — a non-virtual frame is a
 * concrete piece of Blizzard's UI, not something an addon can inherit, and
 * including them would bury the useful results.
 */
function indexTemplates(source: string, file: string): UiTemplate[] {
  const out: UiTemplate[] = [];
  // Match an opening tag and capture its attribute block. Tags routinely span
  // several lines, so this is intentionally newline-tolerant.
  const tagRe = /<([A-Z]\w*)\b([^>]*?)\/?>/gs;

  for (const m of source.matchAll(tagRe)) {
    const attrs = m[2] ?? "";
    if (!/\bvirtual\s*=\s*"true"/i.test(attrs)) continue;

    const name = /\bname\s*=\s*"([^"]+)"/i.exec(attrs)?.[1];
    if (!name) continue;

    const inherits = /\binherits\s*=\s*"([^"]+)"/i.exec(attrs)?.[1] ?? "";
    const mixin = /\bmixin\s*=\s*"([^"]+)"/i.exec(attrs)?.[1] ?? "";
    const secureMixin = /\bsecureMixin\s*=\s*"([^"]+)"/i.exec(attrs)?.[1] ?? "";

    const split = (v: string): string[] =>
      v.split(",").map((s) => s.trim()).filter(Boolean);

    out.push({
      name,
      type: m[1]!,
      inherits: split(inherits),
      mixin: [...split(mixin), ...split(secureMixin)],
      file,
      line: source.slice(0, m.index).split("\n").length,
    });
  }

  return out;
}

/** Extracts mixin tables and their methods from a Lua file. */
function indexMixins(source: string, file: string): UiMixin[] {
  const byName = new Map<string, UiMixin>();
  const lineAt = (offset: number): number => source.slice(0, offset).split("\n").length;

  // `FooMixin = {}` or `FooMixin = CreateFromMixins(A, B)`
  const declRe = /^(\w*Mixin)\s*=\s*(?:\{\s*\}|CreateFromMixins\(([^)]*)\))/gm;
  for (const m of source.matchAll(declRe)) {
    const name = m[1]!;
    byName.set(name, {
      name,
      composedFrom: (m[2] ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      methods: [],
      file,
      line: lineAt(m.index!),
    });
  }

  // `function FooMixin:Bar(` — also picks up methods on mixins declared in
  // another file, which is common for the larger UI packages.
  const methodRe = /^function\s+(\w*Mixin)[:.](\w+)\s*\(/gm;
  for (const m of source.matchAll(methodRe)) {
    const name = m[1]!;
    const method = m[2]!;
    let entry = byName.get(name);
    if (!entry) {
      entry = { name, composedFrom: [], methods: [], file, line: lineAt(m.index!) };
      byName.set(name, entry);
    }
    entry.methods.push(method);
  }

  for (const entry of byName.values()) entry.methods.sort();
  return [...byName.values()];
}

/** `FOO_BAR = "text";` from GlobalStrings-style files. */
function indexGlobalStrings(source: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of source.matchAll(/^([A-Z][A-Z0-9_]{2,})\s*=\s*"((?:[^"\\]|\\.)*)"/gm)) {
    out[m[1]!] = m[2]!.replace(/\\"/g, '"');
  }
  return out;
}

/** Accumulator for one CVar while a flavor is being indexed. */
interface CVarAccumulator {
  refs: number;
  /** File path -> reference count, so the busiest files can be reported. */
  files: Map<string, number>;
  accessors: Set<string>;
  varType?: string;
  labelKey?: string;
  tooltipKey?: string;
}

/**
 * Finds the CVars Blizzard's own UI touches.
 *
 * Two passes, because they answer different questions. Every `GetCVar`/
 * `SetCVar` call says a CVar is real and where it is used; the `Settings.*`
 * registrations say what the options UI calls it, which is the part a human
 * actually recognises. `RegisterCVar` is not a useful source of defaults here —
 * Blizzard registers CVars in C++, and the Lua source contains exactly one
 * call — so this deliberately does not claim to know default values.
 */
function indexCVars(
  source: string,
  file: string,
  into: Map<string, CVarAccumulator>,
): void {
  const get = (name: string): CVarAccumulator => {
    let entry = into.get(name);
    if (!entry) {
      entry = { refs: 0, files: new Map(), accessors: new Set() };
      into.set(name, entry);
    }
    return entry;
  };

  // Pass 1: any accessor called with a literal CVar name.
  const ACCESSOR = /\b(?:C_CVar\.)?((?:Set|Get|Register)CVar[A-Za-z]*)\s*\(\s*"([^"]+)"/g;
  for (const m of source.matchAll(ACCESSOR)) {
    const entry = get(m[2]!);
    entry.refs++;
    entry.accessors.add(m[1]!);
    entry.files.set(file, (entry.files.get(file) ?? 0) + 1);
  }

  // Pass 2: options-UI registrations, for the type and the display strings.
  const SETTING = /Settings\.(?:SetupCVar[A-Za-z]*|RegisterCVarSetting)\s*\(([^)]*)\)/g;
  for (const m of source.matchAll(SETTING)) {
    const args = m[1]!;
    const name = /"([^"]+)"/.exec(args)?.[1];
    // Some registrations pass the name as a constant rather than a literal.
    // Those cannot be resolved without evaluating Lua, so skip them.
    if (!name) continue;

    const entry = get(name);
    entry.varType ??= /Settings\.VarType\.(\w+)/.exec(args)?.[1];

    // The trailing arguments are GlobalString keys. Which is which is not
    // positional across the four registration helpers, but the tooltip always
    // says so in its name.
    const identifiers = [...args.matchAll(/\b([A-Z][A-Z0-9_]{3,})\b/g)].map((i) => i[1]!);
    entry.tooltipKey ??= identifiers.find((id) => id.includes("TOOLTIP"));
    entry.labelKey ??= identifiers.find((id) => !id.includes("TOOLTIP"));
  }
}

async function buildIndex(flavor: string): Promise<UiSourceIndex> {
  const branch = BRANCHES[flavor];
  if (!branch) throw new Error(`unknown flavor: ${flavor}`);

  const dir = await ensureCheckout(branch);
  const commit =
    hasGit() && existsSync(join(dir, ".git")) ? git(["rev-parse", "HEAD"], dir).trim() : "tarball";

  process.stderr.write(`[${flavor}] indexing…\n`);

  const absFiles: string[] = [];
  walk(join(dir, "Interface"), dir, absFiles);

  const files: UiFile[] = [];
  const templates: UiTemplate[] = [];
  const mixins: UiMixin[] = [];
  let globalStrings: Record<string, string> = {};
  const cvarAcc = new Map<string, CVarAccumulator>();
  const packages = new Set<string>();

  for (const abs of absFiles) {
    const rel = relative(dir, abs).split(sep).join("/");
    const source = readFileSync(abs, "utf8");
    const ext = rel.toLowerCase().endsWith(".lua")
      ? "lua"
      : rel.toLowerCase().endsWith(".xml")
        ? "xml"
        : "toc";

    const pkg = packageOf(rel);
    if (pkg) packages.add(pkg);

    files.push({
      path: rel,
      pkg,
      ext,
      lines: source.split("\n").length,
      bytes: statSync(abs).size,
    });

    if (ext === "xml") {
      templates.push(...indexTemplates(source, rel));
    } else if (ext === "lua") {
      mixins.push(...indexMixins(source, rel));
      indexCVars(source, rel, cvarAcc);
      if (/GlobalStrings|Constants/i.test(rel)) {
        globalStrings = { ...globalStrings, ...indexGlobalStrings(source) };
      }
    }
  }

  // Merge mixin entries that span multiple files: keep the declaration site as
  // the canonical location and union the methods found elsewhere.
  const mergedMixins = new Map<string, UiMixin>();
  for (const m of mixins) {
    const existing = mergedMixins.get(m.name);
    if (!existing) {
      mergedMixins.set(m.name, m);
      continue;
    }
    existing.methods = [...new Set([...existing.methods, ...m.methods])].sort();
    if (m.composedFrom.length && !existing.composedFrom.length) {
      existing.composedFrom = m.composedFrom;
      existing.file = m.file;
      existing.line = m.line;
    }
  }

  const finalMixins = [...mergedMixins.values()].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  templates.sort((a, b) => a.name.localeCompare(b.name));
  files.sort((a, b) => a.path.localeCompare(b.path));

  // Keep only the busiest few files per CVar: the point is "where do I look to
  // see how this is used", and a full list for a CVar touched in 40 places is
  // noise that would also bloat the index.
  const cvars: UiCVar[] = [...cvarAcc.entries()]
    .map(([name, acc]) => ({
      name,
      refs: acc.refs,
      files: [...acc.files.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 5)
        .map(([path]) => path),
      accessors: [...acc.accessors].sort(),
      ...(acc.varType ? { varType: acc.varType } : {}),
      ...(acc.labelKey ? { labelKey: acc.labelKey } : {}),
      ...(acc.tooltipKey ? { tooltipKey: acc.tooltipKey } : {}),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    flavor,
    branch,
    commit,
    generatedAt: new Date().toISOString(),
    checkoutDir: dir,
    counts: {
      files: files.length,
      packages: packages.size,
      templates: templates.length,
      mixins: finalMixins.length,
      mixinMethods: finalMixins.reduce((n, m) => n + m.methods.length, 0),
      globalStrings: Object.keys(globalStrings).length,
      cvars: cvars.length,
    },
    packages: [...packages].sort(),
    files,
    templates,
    mixins: finalMixins,
    globalStrings,
    cvars,
  };
}

// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const requested = process.argv.slice(2).filter((a) => !a.startsWith("-"));

  // Naming flavors is an override. With none named, index the default flavor
  // plus every client found installed, so an installed WoW Forever is picked up
  // without a flag.
  let flavors = requested;
  if (requested.length === 0) {
    const chosen = defaultSyncIndexes();
    flavors = chosen.keys;
    process.stderr.write(
      `indexing: ${flavors.join(", ")}` +
        (chosen.installed.length
          ? ` (default flavor plus installed clients: ${chosen.installed.join(", ")}). ` +
            "Name flavors after -- to override.\n"
          : " (default flavor; no installed clients found).\n"),
    );
  }

  await mkdir(CHECKOUT_DIR, { recursive: true });

  const target = resolve(DATA_DIR, "uisource-index.json");

  // Start from what is already indexed. The file holds one entry per flavor,
  // and this used to write only the flavors named on the command line, so
  // syncing `forever` alone silently deleted the retail index, and vice versa.
  let indexes: Record<string, UiSourceIndex> = {};
  if (existsSync(target)) {
    try {
      indexes = JSON.parse(readFileSync(target, "utf8")) as Record<string, UiSourceIndex>;
    } catch {
      process.stderr.write("existing index is unreadable, rebuilding it from scratch\n");
    }
  }

  for (const flavor of flavors) {
    indexes[flavor] = await buildIndex(flavor);
    process.stderr.write(
      `[${flavor}] ${JSON.stringify(indexes[flavor]!.counts)}\n`,
    );
  }

  writeAtomic(target, JSON.stringify(indexes));
  process.stderr.write(
    `\nwrote ${target} (${Object.keys(indexes).join(", ")})\nDone.\n`,
  );
}

main().catch((err) => {
  process.stderr.write(`sync-ui-source failed: ${(err as Error).stack}\n`);
  process.exit(1);
});
