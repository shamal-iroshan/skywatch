// Keeps network hiccups from showing a crash dialog.
//
// The recorder and the cloud session use the network with no window open. When a
// route disappears mid-request (sleep, VPN, router bypass) Node reports it as an
// uncaught error, which Electron shows as a modal "JavaScript error" box the user
// can do nothing about. Those network errors are logged and absorbed; every other
// error is still fatal, exactly as without this guard.

import { app, dialog } from "electron";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const NETWORK_FAILURES = new Set([
  "ECONNABORTED",
  "ECONNREFUSED",
  "ECONNRESET",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETDOWN",
  "ENETUNREACH",
  "ENOTFOUND",
  "EPIPE",
  "ETIMEDOUT",
]);

function isNetworkFailure(value: unknown): boolean {
  const code = (value as NodeJS.ErrnoException | null)?.code;
  return typeof code === "string" && NETWORK_FAILURES.has(code);
}

/** Skip repeats, so a machine that stays offline doesn't grow the log forever. */
let lastFailureLogged = "";

/** Print and append to <logs>/main.log. */
function logFailure(kind: string, value: unknown): void {
  // The error code isn't in the message, so add it.
  const detail =
    value instanceof Error
      ? `${(value as NodeJS.ErrnoException).code ?? ""} ${value.stack ?? value.message}`.trim()
      : String(value);
  console.error(`[main] ${kind}: ${detail}`);
  if (detail === lastFailureLogged) return;
  lastFailureLogged = detail;
  try {
    const directory = app.getPath("logs");
    mkdirSync(directory, { recursive: true });
    appendFileSync(
      join(directory, "main.log"),
      `[${new Date().toISOString()}] ${kind}: ${detail}\n`,
    );
  } catch {
    // Failing to log isn't worth crashing for.
  }
}

/**
 * Our handler replaces Electron's, so a real fault has to show the dialog and
 * throw again itself. Throwing from here doesn't recurse: Node exits.
 */
function fatal(kind: string, value: unknown): never {
  const detail = value instanceof Error ? (value.stack ?? value.message) : String(value);
  try {
    dialog.showErrorBox("A JavaScript error occurred in the main process", detail);
  } catch {
    // Before the app is ready there's no dialog; the throw still happens.
  }
  throw value instanceof Error ? value : new Error(`${kind}: ${detail}`);
}

export function installCrashGuard(): void {
  process.on("unhandledRejection", (reason) => {
    logFailure("unhandled rejection", reason);
    if (!isNetworkFailure(reason)) fatal("unhandled rejection", reason);
  });
  process.on("uncaughtException", (error) => {
    logFailure("uncaught exception", error);
    if (!isNetworkFailure(error)) fatal("uncaught exception", error);
  });
}
