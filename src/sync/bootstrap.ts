/**
 * Runs the data syncs in the background of a live server, so a new install
 * needs no setup command: the first launch fetches whatever is missing.
 *
 * Each sync runs in a worker thread rather than a child process. Inside a
 * desktop client's bundled runtime `process.execPath` is that application, so
 * spawning it could open another copy of the app. A worker also ends with the
 * server; an interrupted step leaves nothing half-written and simply runs again
 * on the next launch.
 */

import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { Worker } from "node:worker_threads";

import { DATA_PATHS, resolveFlavor } from "../config.js";
import { resetFileCaches } from "../gamedata/files.js";
import { cacheRoot, isCheckout } from "../paths.js";
import { resetUiSourceCache } from "../uisource/index.js";
import { listfileCsv, modelDataReady, resetModelCache } from "../wowexport/index.js";
import {
  STEPS,
  acquireLock,
  logPath,
  readState,
  releaseLock,
  writeState,
  type Step,
  type SyncState,
} from "./state.js";

const RETRY_AFTER_MS = 24 * 60 * 60 * 1000;

function isMissing(step: Step): boolean {
  if (step === "ui-source") return !existsSync(DATA_PATHS.uiSource);
  if (step === "model-data") return !modelDataReady();
  let atlasKey = "mainline";
  try {
    atlasKey = resolveFlavor().apiIndex;
  } catch {
    /* A bad WOW_DEFAULT_FLAVOR falls back to retail, as the sync itself does. */
  }
  return (
    !existsSync(DATA_PATHS.files) ||
    !existsSync(listfileCsv()) ||
    !existsSync(DATA_PATHS.atlasFor(atlasKey))
  );
}

/**
 * The steps a first run should fetch. One that already ran to the end in the
 * last day and still left a gap (no network, a blocked host) is not repeated on
 * every launch.
 */
export function stepsToBootstrap(now = Date.now()): Step[] {
  const { attempted = {} } = readState();
  return STEPS.filter((step) => {
    const last = attempted[step];
    return isMissing(step) && !(last && now - Date.parse(last) < RETRY_AFTER_MS);
  });
}

/** Resolves to what went wrong, or null. */
function runStep(step: Step, args: string[]): Promise<string | null> {
  return new Promise((done) => {
    let firstError = "";
    let crash: string | undefined;
    const log = (chunk: Buffer | string) => {
      const body = chunk.toString();
      firstError ||= body.split("\n").find((line) => /failed|error/i.test(line))?.trim() ?? "";
      try {
        appendFileSync(logPath(), body);
      } catch {
        /* Losing the log must not stop the sync. */
      }
    };
    const worker = new Worker(new URL(`./${step}.js`, import.meta.url), {
      argv: args,
      // stdout is the MCP transport. Never let a worker share it.
      stdout: true,
      stderr: true,
      // A credential prompt would hang forever with nobody to answer it.
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
    worker.stdout.on("data", log);
    worker.stderr.on("data", log);
    worker.on("error", (err) => {
      crash = err.message;
      log(`${err.stack ?? err.message}\n`);
    });
    worker.on("exit", (code) =>
      done(code === 0 && !crash ? null : crash || firstError || `exit code ${code}`),
    );
    // A client that hangs up should not have to wait for a download.
    worker.unref();
  });
}

/**
 * Starts the given steps and returns at once. False means a sync is already
 * running, here or in another client's server.
 */
export function startSync(steps: Step[], argsFor: (step: Step) => string[] = () => []): boolean {
  if (steps.length === 0 || !acquireLock()) return false;
  process.once("exit", releaseLock);

  const state: SyncState = {
    ...readState(),
    startedAt: new Date().toISOString(),
    steps,
    current: steps[0]!,
  };
  const save = () => {
    try {
      writeState(state);
    } catch {
      /* Progress reporting only. */
    }
  };
  save();

  void (async () => {
    try {
      writeFileSync(logPath(), "");
      for (const step of steps) {
        state.current = step;
        save();
        appendFileSync(logPath(), `\n== ${step} ==\n`);
        let problem = await runStep(step, argsFor(step));
        if (!problem && isMissing(step)) problem = "part of it could not be downloaded";
        state.attempted = { ...state.attempted, [step]: new Date().toISOString() };
        state.failed = { ...state.failed };
        if (problem) state.failed[step] = problem;
        else delete state.failed[step];
        resetUiSourceCache();
        resetFileCaches();
        resetModelCache();
      }
    } catch (err) {
      process.stderr.write(`background sync failed: ${(err as Error).message}\n`);
    } finally {
      delete state.current;
      save();
      releaseLock();
      process.removeListener("exit", releaseLock);
      process.stderr.write("background sync finished\n");
    }
  })();
  return true;
}

/** Called once per server start. Never throws, never blocks the handshake. */
export function bootstrapIfNeeded(): void {
  // A clone syncs with its package scripts, and CI has no use for the data.
  if (isCheckout() || process.env.CI) return;
  if (/^(0|off|false|no)$/i.test(process.env.WOW_MCP_AUTO_SYNC?.trim() ?? "")) return;
  try {
    const steps = stepsToBootstrap();
    if (startSync(steps)) {
      process.stderr.write(
        `Fetching ${steps.join(", ")} into ${cacheRoot()} in the background. ` +
          "Set WOW_MCP_AUTO_SYNC=off to turn this off.\n",
      );
    }
  } catch (err) {
    process.stderr.write(`background sync could not start: ${(err as Error).message}\n`);
  }
}
