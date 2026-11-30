/// <reference types="vite/client" />

// Injected by vite.config.ts's `define`, from package.json's "version".
declare const __APP_VERSION__: string;

interface RouterAddress {
  router: string | null;
  routerDefault: string;
}

// Exposed by the Electron preload bridge; absent in the browser and extension.
interface Window {
  skywatch?: {
    versions: { electron: string; chrome: string };
    // The host OS ("darwin" | "win32" | "linux" | …), so a control can name the
    // right surface (menu bar vs taskbar) without sniffing the user agent.
    platform: string;
    // Opens the repo or donation page in the default browser.
    openProjectLink?: (key: import("@core/projectLinks").ProjectLinkKey) => void;
    // Update check (main asks GitHub for the latest release).
    updateState?: () => Promise<import("@core/updateCheck").UpdateState>;
    setUpdateChecks?: (on: boolean) => Promise<import("@core/updateCheck").UpdateState>;
    skipUpdate?: (version: string) => Promise<import("@core/updateCheck").UpdateState>;
    onUpdateState?: (
      listener: (state: import("@core/updateCheck").UpdateState) => void,
    ) => () => void;
    signIn: () => Promise<{ ok: boolean; message?: string }>;
    cloud: (request: {
      path: string;
      method?: string;
      body?: unknown;
    }) => Promise<{ status: number; body: unknown }>;
    selfIdentity: () => Promise<{
      ipAddresses: string[];
      macAddresses: string[];
      clientId?: number;
    }>;
    rememberSelfDevice?: (clientId: number) => Promise<void>;
    recorderInProcess: () => Promise<boolean>;
    // Where the host dials the router, with the default it falls back to. Absent
    // on hosts that reach it some other way, which is what keeps the setting from
    // rendering there.
    routerAddress?: () => Promise<RouterAddress>;
    setRouterAddress?: (address: string | null) => Promise<RouterAddress | null>;
    // The throughput-readout controls — the macOS menu bar, or the tray icon on
    // Windows and Linux. Optional because the browser build has no host, and the
    // settings toggle renders only where `setMenuBarThroughput` is present.
    menuBarThroughput?: () => Promise<boolean>;
    setMenuBarThroughput?: (on: boolean) => Promise<boolean>;
    onMenuBarThroughput?: (listener: (on: boolean) => void) => () => void;
    // Windows only: the floating ↓/↑ widget.
    throughputWidget?: () => Promise<boolean>;
    setThroughputWidget?: (on: boolean) => Promise<boolean>;
    onThroughputWidget?: (listener: (on: boolean) => void) => () => void;
    reportThroughput?: (downBps: number, upBps: number) => void;
    // Drop the macOS tray icon so only the readout shows. macOS only, so optional.
    hideTrayIcon?: () => Promise<boolean>;
    setHideTrayIcon?: (hidden: boolean) => Promise<boolean>;
    onHideTrayIcon?: (listener: (hidden: boolean) => void) => () => void;
    // macOS menu-bar icon style. macOS only, so optional.
    trayIconStyle?: () => Promise<"template" | "outline" | "original">;
    setTrayIconStyle?: (
      style: "template" | "outline" | "original",
    ) => Promise<"template" | "outline" | "original">;
    onTrayIconStyle?: (
      listener: (style: "template" | "outline" | "original") => void,
    ) => () => void;
  };
}
