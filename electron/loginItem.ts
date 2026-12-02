// Start-at-login on every platform the app ships for, behind one interface.
//
// macOS has a login-item API that also reports whether this launch came from
// it. Windows has the API but no "opened hidden" concept, so the login item
// carries --hidden and the launch checks its own arguments. Linux has nothing,
// so the app writes an XDG autostart entry (loginItemEntry.ts) with the same
// flag. Callers never see the difference: enabled / set / opened-at-login.

import { app } from "electron";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { autostartFile, desktopEntry, HIDDEN_FLAG, launchCommand } from "./loginItemEntry";

function linuxEntryPath(): string {
  return autostartFile(process.env, homedir());
}

export function loginItemEnabled(): boolean {
  switch (process.platform) {
    case "linux":
      return existsSync(linuxEntryPath());
    case "win32":
      // The settings are matched by their arguments, so the query names ours.
      return app.getLoginItemSettings({ args: [HIDDEN_FLAG] }).openAtLogin;
    default:
      return app.getLoginItemSettings().openAtLogin;
  }
}

/**
 * Turn start-at-login on or off. Returns whether it took.
 *
 * Never throws. The macOS and Windows APIs never do, and callers were written
 * against them: the first-run default calls this during startup, where an
 * exception is an uncaught crash before any window exists. On Linux this is a
 * file write into the user's config, which fails with EACCES whenever that
 * folder was once created by something run under sudo — a reason to skip
 * autostart, not to refuse to open.
 */
export function setLoginItem(enabled: boolean): boolean {
  switch (process.platform) {
    case "linux": {
      const file = linuxEntryPath();
      try {
        if (!enabled) {
          rmSync(file, { force: true });
          return true;
        }
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, desktopEntry(launchCommand(process.env, process.execPath)), "utf8");
        return true;
      } catch (error) {
        console.error(
          `[login-item] could not ${enabled ? "write" : "remove"} ${file}: ${(error as Error).message}`,
        );
        return false;
      }
    }
    case "win32":
      app.setLoginItemSettings({ openAtLogin: enabled, args: [HIDDEN_FLAG] });
      return true;
    default:
      app.setLoginItemSettings({ openAtLogin: enabled, openAsHidden: true });
      return true;
  }
}

/** Whether this launch was the login item's, and so should stay in the tray. */
export function openedAtLogin(): boolean {
  if (process.platform === "darwin") return app.getLoginItemSettings().wasOpenedAtLogin;
  return process.argv.includes(HIDDEN_FLAG);
}

/**
 * On the first packaged run, turn start-at-login on: the recorder only catches
 * outages while it runs. A dev run must not leave a login item pointing at
 * node_modules/electron, so there it only removes one.
 */
export function applyFirstRunLoginItem(): void {
  if (!app.isPackaged) {
    // macOS refuses changes for a non-bundled app; only clear an existing one.
    if (loginItemEnabled()) setLoginItem(false);
    return;
  }
  const marker = join(app.getPath("userData"), ".setup-done");
  if (existsSync(marker)) return;
  // Not marked done if it failed, so it is tried again next launch.
  if (!setLoginItem(true)) return;
  try {
    writeFileSync(marker, new Date().toISOString());
  } catch {
    // Then the default is just offered again next launch.
  }
}
