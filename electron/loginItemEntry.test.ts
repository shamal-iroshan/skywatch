import { describe, expect, it } from "vitest";
import { autostartFile, desktopEntry, HIDDEN_FLAG, launchCommand } from "./loginItemEntry";

describe("autostartFile", () => {
  it("defaults to ~/.config/autostart", () => {
    expect(autostartFile({}, "/home/sam")).toBe("/home/sam/.config/autostart/skywatch.desktop");
  });

  it("honours XDG_CONFIG_HOME when set, and ignores it when empty", () => {
    expect(autostartFile({ XDG_CONFIG_HOME: "/cfg" }, "/home/sam")).toBe(
      "/cfg/autostart/skywatch.desktop",
    );
    expect(autostartFile({ XDG_CONFIG_HOME: "" }, "/home/sam")).toBe(
      "/home/sam/.config/autostart/skywatch.desktop",
    );
  });
});

describe("launchCommand", () => {
  it("records the AppImage itself rather than its temporary mount", () => {
    expect(
      launchCommand({ APPIMAGE: "/home/sam/Apps/Skywatch.AppImage" }, "/tmp/.mount_x/skywatch"),
    ).toBe(`"/home/sam/Apps/Skywatch.AppImage" ${HIDDEN_FLAG}`);
  });

  it("falls back to the executable for an installed build", () => {
    expect(launchCommand({}, "/opt/Skywatch/skywatch")).toBe(
      `"/opt/Skywatch/skywatch" ${HIDDEN_FLAG}`,
    );
  });

  it("escapes what a Desktop Entry reserves inside quotes", () => {
    expect(launchCommand({}, '/a "b" $c `d` \\e')).toBe(
      `"/a \\"b\\" \\$c \\\`d\\\` \\\\e" ${HIDDEN_FLAG}`,
    );
  });
});

describe("desktopEntry", () => {
  it("is a hidden, non-terminal application entry running the command", () => {
    const entry = desktopEntry('"/opt/Skywatch/skywatch" --hidden');
    expect(entry.startsWith("[Desktop Entry]\n")).toBe(true);
    expect(entry).toContain("Type=Application\n");
    expect(entry).toContain("Name=Skywatch\n");
    expect(entry).toContain('Exec="/opt/Skywatch/skywatch" --hidden\n');
    expect(entry).toContain("Terminal=false\n");
    expect(entry).toContain("NoDisplay=true\n");
    expect(entry.endsWith("\n")).toBe(true);
  });
});
