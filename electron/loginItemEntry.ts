// The XDG autostart entry that starts the app at login on Linux. Pure: no
// Electron, no filesystem, so loginItem.ts can be thin and this can be tested.
//
// Linux has no login-item API for Electron to wrap. Every freedesktop session
// manager (GNOME, KDE, XFCE, Cinnamon, …) instead launches each .desktop file in
// ~/.config/autostart at login, so writing one there is the portable answer.

import { join } from "node:path";

/** Passed by the autostart entry (and the Windows login item) so a launch at login
 *  stays in the tray rather than opening a window. */
export const HIDDEN_FLAG = "--hidden";

export const AUTOSTART_FILE_NAME = "skywatch.desktop";

export function autostartFile(env: NodeJS.ProcessEnv, home: string): string {
  // XDG_CONFIG_HOME is honoured when set and non-empty; the spec's default is ~/.config.
  const configHome = env.XDG_CONFIG_HOME || join(home, ".config");
  return join(configHome, "autostart", AUTOSTART_FILE_NAME);
}

/** Quote one argument for a Desktop Entry `Exec=` line: double quotes, with the
 *  four characters the spec reserves inside them backslash-escaped. */
function quoteExecArgument(value: string): string {
  return `"${value.replace(/[\\"$`]/g, (character) => `\\${character}`)}"`;
}

/**
 * What the session manager should run.
 *
 * Under an AppImage, process.execPath is the mount point of the image, which
 * exists only while it runs — launching that later fails. The AppImage runtime
 * exports the image's own path as APPIMAGE, so that is what gets recorded. An
 * installed build (deb) runs from a stable path, and execPath is right.
 */
export function launchCommand(env: NodeJS.ProcessEnv, execPath: string): string {
  const binary = env.APPIMAGE || execPath;
  return `${quoteExecArgument(binary)} ${HIDDEN_FLAG}`;
}

export function desktopEntry(exec: string, name = "Skywatch"): string {
  return [
    "[Desktop Entry]",
    "Type=Application",
    `Name=${name}`,
    `Exec=${exec}`,
    "Comment=Starlink history recorder",
    "Terminal=false",
    "NoDisplay=true",
    "X-GNOME-Autostart-enabled=true",
    "",
  ].join("\n");
}
