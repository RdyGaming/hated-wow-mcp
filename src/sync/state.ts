/**
 * What the background sync is doing, as a small file beside the synced data.
 *
 * It is a file rather than a variable because several clients can each run
 * their own copy of the server against one cache: only one of them downloads,
 * and the others still need to say so instead of claiming nothing is there.
 *
 * Kept free of imports from config.ts, which uses this to word its messages.
 */

import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";

import { cacheRoot } from "../paths.js";

/** In the order they run: seconds each for the first two, a minute or two for the last. */
export const STEPS = ["model-data", "game-data", "ui-source"] as const;
export type Step = (typeof STEPS)[number];

export interface SyncState {
  startedAt?: string;
  /** The steps of the current or last run, and which of them is running. */
  steps?: Step[];
  current?: Step;
  /** When each step last ran to the end, whether or not it worked. */
  attempted?: Partial<Record<Step, string>>;
  failed?: Partial<Record<Step, string>>;
}

const statePath = () => join(cacheRoot(), "sync-state.json");
const lockPath = () => join(cacheRoot(), "sync.lock");
export const logPath = () => join(cacheRoot(), "sync.log");

/** Writes beside the target and renames, so a reader never sees half a file. */
export function writeAtomic(path: string, body: string): void {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, body, "utf8");
  renameSync(tmp, path);
}

export function readState(): SyncState {
  try {
    return JSON.parse(readFileSync(statePath(), "utf8")) as SyncState;
  } catch {
    return {};
  }
}

export function writeState(state: SyncState): void {
  writeAtomic(statePath(), JSON.stringify(state));
}

/** True while a live process holds the lock. */
function lockHeld(): boolean {
  let pid: number;
  try {
    pid = Number(readFileSync(lockPath(), "utf8"));
  } catch {
    return false;
  }
  // Just created by another process that has not written its pid yet.
  if (!pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM means the process exists but belongs to someone else.
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Takes the cross-process lock, replacing one left by a process that died. */
export function acquireLock(): boolean {
  mkdirSync(cacheRoot(), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(lockPath(), "wx");
      writeSync(fd, String(process.pid));
      closeSync(fd);
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      if (lockHeld()) return false;
      rmSync(lockPath(), { force: true });
    }
  }
  return false;
}

export function releaseLock(): void {
  try {
    if (Number(readFileSync(lockPath(), "utf8")) === process.pid) {
      rmSync(lockPath(), { force: true });
    }
  } catch {
    /* Already gone. */
  }
}

/** One line on the sync in progress, or null when none is running. */
export function syncProgress(): string | null {
  const { current, steps = [], startedAt } = readState();
  if (!current || !lockHeld()) return null;
  const seconds = startedAt ? Math.round((Date.now() - Date.parse(startedAt)) / 1000) : 0;
  return (
    `Data is downloading in the background right now (step ${steps.indexOf(current) + 1} of ` +
    `${steps.length}: ${current}, started ${seconds}s ago).`
  );
}
