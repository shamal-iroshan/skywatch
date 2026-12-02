// Desktop notifications: alert banners from the recorder (with or without a
// window), and the single "are notifications working?" state that the tray and
// the window both show.

import { app, ipcMain, Notification } from "electron";
import {
  describeTransition,
  NotificationThrottle,
  type NotificationState,
} from "../core/alertNotification";
import { onAlertTransitions } from "./collector";
import { t } from "./i18n";
import { NOTIFICATION_STATE_CHANNEL } from "./ipc";
import { onPreferencesChanged, preferences, setPreference } from "./preferences";
import { onWindowLoaded, sendToWindow, showWindow, windowIsForeground } from "./window";

/** How long to wait for a "show" event that some platforms never send. */
const SHOW_CONFIRM_MS = 1_500;

/**
 * Why the last notification failed, or null while they arrive. Only known by
 * trying: macOS silently drops notifications from an app it doesn't trust.
 */
let failureReason: string | null = null;
const stateListeners = new Set<(state: NotificationState) => void>();

/** Unsigned dev builds are always refused by macOS, whatever System Settings say. */
function undeliverableReason(): string {
  return app.isPackaged
    ? t("desktop.notificationsUndeliverable")
    : t("desktop.notificationsDevRun");
}

/** What the user asked for, plus whether the OS is delivering. */
export function notificationState(): NotificationState {
  const wanted = preferences().notifications;
  return failureReason === null
    ? { wanted, deliverable: true }
    : { wanted, deliverable: false, reason: failureReason };
}

/** Runs whenever the state may have changed (the tray keeps its items in sync). */
export function onNotificationStateChange(listener: (state: NotificationState) => void): void {
  stateListeners.add(listener);
}

function publishNotificationState(): void {
  const state = notificationState();
  for (const listener of stateListeners) listener(state);
  sendToWindow(NOTIFICATION_STATE_CHANNEL, state);
}

function recordDelivery(delivered: boolean): void {
  const reason = delivered ? null : undeliverableReason();
  if (reason === failureReason) return;
  failureReason = reason;
  publishNotificationState();
}

export interface PostResult {
  delivered: boolean;
  reason?: string;
}

/**
 * Show one notification and report whether the OS took it. Clicking it opens
 * the window. Uses the system sound (macOS ignores bundled sounds); the
 * per-severity chime is played by the window when it is in front.
 */
export function postNotification(title: string, body: string): Promise<PostResult> {
  if (!Notification.isSupported()) {
    recordDelivery(false);
    return Promise.resolve({ delivered: false, reason: undeliverableReason() });
  }
  const notification = new Notification({ title, body });
  notification.on("click", showWindow);
  return new Promise((resolve) => {
    let settled = false;
    const settle = (delivered: boolean) => {
      if (settled) return;
      settled = true;
      recordDelivery(delivered);
      resolve(
        delivered ? { delivered: true } : { delivered: false, reason: undeliverableReason() },
      );
    };
    notification.on("show", () => settle(true));
    notification.on("failed", () => settle(false));
    notification.show();
    // No "show" event on some platforms: assume it worked.
    setTimeout(() => settle(true), SHOW_CONFIRM_MS);
  });
}

/** Fire-and-forget version for callers that don't need the result. */
export function notify(title: string, body: string): void {
  void postNotification(title, body).catch(() => {});
}

/**
 * Turn the recorder's alerts into notifications. Skipped while the window is in
 * front (it plays its own chime), and rate-limited per alert by the reading's
 * own time so a flapping link doesn't spam.
 */
export function startAlertNotifications(): void {
  const throttle = new NotificationThrottle();
  onAlertTransitions((transitions) => {
    // Only an explicit yes counts; an unset preference isn't consent.
    if (preferences().notifications !== true) return;
    for (const transition of transitions) {
      const notification = describeTransition(transition, t);
      if (!notification) continue;
      if (!throttle.allow(notification.key, transition.atMs)) continue;
      if (windowIsForeground()) continue;
      notify(notification.title, notification.body);
    }
  });
}

export function registerNotificationIpc(): void {
  ipcMain.handle("notify", (_event, { title, body }: { title: string; body: string }) =>
    postNotification(title, body),
  );
  ipcMain.handle("get-notification-state", () => notificationState());
  ipcMain.handle("set-notifications-wanted", (_event, wanted: boolean) => {
    setPreference("notifications", wanted === true);
    return notificationState();
  });
  onPreferencesChanged(publishNotificationState);
  // A freshly loaded page starts from the real state.
  onWindowLoaded(publishNotificationState);
}
