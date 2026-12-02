// Who stores the address the app dials the router at: the desktop app's main
// process (packaged), or the dev server's proxy (dev). main.tsx binds one at
// start-up; with none bound the setting doesn't render.

export interface RouterAddress {
  router: string | null;
  routerDefault: string;
}

/** A refused write means the address didn't parse. */
export type RouterAddressWriteResult =
  { ok: true; addresses: RouterAddress } | { ok: false; reason: "invalid" };

export interface RouterAddressBinding {
  read: () => Promise<RouterAddress>;
  /** A null address clears the setting back to the default. Anything refused
   *  leaves what is stored untouched. */
  write: (address: string | null) => Promise<RouterAddressWriteResult>;
}

let binding: RouterAddressBinding | null = null;

/** Called once by a host entry point, before the UI renders. */
export function setRouterAddressHost(hostBinding: RouterAddressBinding): void {
  binding = hostBinding;
}

export function routerAddressHost(): RouterAddressBinding | null {
  return binding;
}
