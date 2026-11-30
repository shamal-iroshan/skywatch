# Privacy Policy

Skywatch is a desktop app that monitors the performance and health of your
Starlink. This page describes what the app does with your data.

## What stays on your machine

Skywatch talks directly to your dish and router over your own LAN, including
while its window is closed. Everything it measures — throughput, latency,
power draw, obstruction, outages, thermal events, radio temps, device lists —
is written to local storage on your machine and is never transmitted
anywhere. There is no backend, no analytics, and no telemetry collection.

## The optional "connect account" feature

If you choose to sign in with your own Starlink account (the "Cloud account"
tab), the app opens a Starlink login window and keeps the resulting session
on your device only:

- The session is stored in the app's local data directory, encrypted with
  your OS's keychain where available.
- The session is used solely to read your own plan, billing, and usage data
  directly from `starlink.com` on your behalf, and to pause and resume
  devices on your own network when a network rule you set up calls for it.
- It is never sent to any third party — there is no server that could
  receive it. Disconnecting the account clears the stored session.

This feature is entirely opt-in. If you never sign in, no Starlink account
session is created or stored.

## Third parties

Two features reach outside your network, and neither sends your Starlink data:

- **Speed test.** The in-app speed test measures your connection against
  Cloudflare's public speed-test infrastructure, the same way any
  browser-based speed test does. That request carries no personal data beyond
  what any internet connection to Cloudflare already involves.
- **Update check.** A few times a day the app asks GitHub's public API which
  Skywatch version is the latest, so it can tell you when an update is out.
  The request carries nothing about you or your Starlink, only what any web
  request to GitHub involves. You can switch it off in Settings › App ›
  Check for updates.

## Feedback

The Feedback page on the Skywatch website uses a Google Form. What you type
there, and the app version and operating system the app fills in for you, is
sent to Google Forms and read only by the developer. Nothing is sent unless you
press Submit, and an email address is optional, only if you would like a reply.
Google's own privacy policy covers how Google Forms handles the submission.

## Changes

If a future feature changes what leaves your machine, this document will be
updated before that feature ships, and any such feature will require its own
explicit opt-in.
