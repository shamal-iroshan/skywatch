// Connecting the Starlink account from a real starlink.com login, with no
// copy-paste: a login window in its own cookie partition, whose session is
// handed to the cloud client the moment it exists.

import { BrowserWindow, session } from "electron";
import type { CloudResult } from "../cloud/starlinkCloudHandler";
import { t } from "./i18n";

const LOGIN_URL = "https://www.starlink.com/account";
// Its own partition, so signing out can wipe these cookies and a reconnect
// starts from a fresh login.
const LOGIN_PARTITION = "persist:starlink-login";

type Connect = (cookie: string) => Promise<CloudResult>;
type SignInAttempt = { status: number; message?: string };
export type SignInResult = { ok: boolean; message?: string };

/** Forget the login window's Starlink cookies (on sign-out), so reconnecting is
 *  a real sign-in rather than silently reusing a live one. */
export async function clearLoginCookies(): Promise<void> {
  await session.fromPartition(LOGIN_PARTITION).clearStorageData({ storages: ["cookies"] });
}

/** Verify whatever session the login partition holds right now, connecting the
 *  account if it is good. null means there is no session there to try. */
async function verifyPartitionSession(connect: Connect): Promise<SignInAttempt | null> {
  const all = await session.fromPartition(LOGIN_PARTITION).cookies.get({ domain: "starlink.com" });
  const cookie = all.map((c) => `${c.name}=${c.value}`).join("; ");
  // Only a completed login carries the Sso cookie; earlier loads have none.
  if (!/Starlink\.Com\.Sso=/.test(cookie)) return null;
  const { status, body } = await connect(cookie);
  return { status, message: (body as { message?: string }).message };
}

/**
 * Connect the account from a real Starlink login, with no copy-paste. A partition
 * that is still signed in is adopted without showing anything at all; otherwise a
 * login window opens and the session is taken the moment it exists. Resolves when
 * connected, or when the user closes the window.
 */
export async function signInWithStarlink(
  connect: Connect,
  parent?: BrowserWindow,
): Promise<SignInResult> {
  // Reconnecting an account whose login is still live needs no window: the session
  // is already in the jar, so showing starlink.com would only flash the site up and
  // tear it down again.
  const existing = await verifyPartitionSession(connect);
  if (existing?.status === 200) return { ok: true };
  return openLoginWindow(connect, parent);
}

function openLoginWindow(connect: Connect, parent?: BrowserWindow): Promise<SignInResult> {
  return new Promise((resolve) => {
    const win = new BrowserWindow({
      width: 1124,
      height: 800,
      parent,
      modal: Boolean(parent),
      title: t("desktop.signInTitle"),
      autoHideMenuBar: true,
      webPreferences: { partition: LOGIN_PARTITION },
    });
    // macOS draws a modal child window as a sheet: attached to the parent, and
    // with no title bar of its own, so it carries no close button — `isClosable()`
    // still answers true, but there is nothing on screen to click. Escape is the
    // platform's own cancel gesture for a sheet, and intercepting the key before
    // the page sees it keeps starlink.com from swallowing it. Closing here lands
    // on the `closed` handler below, which resolves the cancelled result.
    win.webContents.on("before-input-event", (_event, input) => {
      if (input.type === "keyDown" && input.key === "Escape") win.close();
    });

    const cookies = session.fromPartition(LOGIN_PARTITION).cookies;
    // A verified session is the only thing that latches. An attempt that fails
    // proves nothing about the next one, so failure must not close the door.
    let connected = false;
    let adopting = false;

    async function tryAdopt(): Promise<void> {
      if (connected || adopting) return;
      adopting = true;
      try {
        // The session is minted over a series of redirects, and the durable Sso
        // cookie can land a beat before the short-lived token that authorizes it.
        // So re-read the jar on every attempt: replaying one snapshot can only
        // reproduce that snapshot's own failure, which is what made a cold login
        // report "didn't authenticate" while the very next one succeeded.
        let rejected: SignInAttempt | null = null;
        for (let attempt = 0; attempt < 4; attempt++) {
          if (attempt > 0) await new Promise((wait) => setTimeout(wait, 700));
          const result = await verifyPartitionSession(connect);
          if (!result) continue;
          if (result.status === 200) {
            connected = true;
            win.destroy();
            resolve({ ok: true });
            return;
          }
          rejected = result;
        }
        // Every read of a real session was refused, so the session is the problem:
        // close and say so, rather than leaving the user parked on their signed-in
        // account with nothing indicating the app didn't take it. An upstream fault
        // (502) is not that verdict — leave the window up so a later load retries.
        if (rejected && rejected.status !== 502) {
          win.destroy();
          resolve({ ok: false, message: rejected.message });
        }
      } finally {
        adopting = false;
      }
    }

    // The durable cookie being written IS the completed login — it happens during
    // the redirect right after the code is verified, well before the account page
    // has rendered. Waiting on did-finish-load instead meant sitting on Starlink's
    // dashboard for seconds with the session already in hand.
    const onCookieChanged = (
      _event: unknown,
      cookie: { name: string; domain?: string },
      _cause: unknown,
      removed: boolean,
    ) => {
      if (removed || cookie.name !== "Starlink.Com.Sso") return;
      if (!/(^|\.)starlink\.com$/.test(cookie.domain ?? "")) return;
      void tryAdopt();
    };
    cookies.on("changed", onCookieChanged);

    // Kept as the backstop: a jar that already holds the session fires no change
    // event, so on that path a finished load is the only thing left to react to.
    win.webContents.on("did-finish-load", () => void tryAdopt());
    win.on("closed", () => {
      // The listener lives on the partition's session, not the window, so it would
      // outlive this sign-in and stack up across the next ones.
      cookies.removeListener("changed", onCookieChanged);
      // A close we initiated has already resolved with its own verdict, so this only
      // ever speaks for the user closing the window themselves.
      if (!connected) resolve({ ok: false, message: "Sign-in was cancelled." });
    });
    void win.loadURL(LOGIN_URL);
  });
}
