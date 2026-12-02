// What the host gives the recorder so it can enforce data allowances. Pausing a
// device goes through the Starlink account (the LAN API refuses it on current
// firmware), so only a host holding an account session can install a pauser.
// Standalone, the recorder still measures and announces limits and records each
// pause as failed.

type DevicePauser = (clientId: number, paused: boolean) => Promise<void>;

let devicePauser: DevicePauser | null = null;
let readAccountSignedIn: (() => boolean) | null = null;

export function setDevicePauser(pauser: DevicePauser | null): void {
  devicePauser = pauser;
}

/** The account is signed in and out while the app runs, so it is asked each time. */
export function setAccountSessionReader(reader: (() => boolean) | null): void {
  readAccountSignedIn = reader;
}

export function getDevicePauser(): DevicePauser | null {
  return devicePauser;
}

export function accountSignedIn(): boolean {
  return readAccountSignedIn?.() === true;
}

/** Whether a pause sent now would be carried out. */
export function pauseEnforceable(): boolean {
  return devicePauser !== null && accountSignedIn();
}
