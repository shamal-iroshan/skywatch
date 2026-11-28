// Points every download button at the matching file in the latest GitHub release,
// so publishing a new version updates this page with no redeploy. If the API
// can't be reached (offline, rate limited, no release yet) the buttons keep their
// fallback link to the Releases page.

const REPO = "shamal-iroshan/Skywatch";
const RELEASES_URL = `https://github.com/${REPO}/releases/latest`;

// Asset key → file-name pattern, matching electron-builder's artifact names.
const ASSET_PATTERNS = {
  "mac-arm64": /arm64\.dmg$/i,
  "mac-x64": /x64\.dmg$/i,
  "win-x64": /x64\.exe$/i,
  "win-arm64": /arm64\.exe$/i,
  "linux-appimage-x64": /(x86_64|x64)\.AppImage$/i,
  "linux-appimage-arm64": /arm64\.AppImage$/i,
  "linux-deb-x64": /(amd64|x64)\.deb$/i,
  "linux-deb-arm64": /arm64\.deb$/i,
};

const PLATFORM_NAMES = { mac: "macOS", windows: "Windows", linux: "Linux" };
const PRIMARY_ASSET = { mac: "mac-arm64", windows: "win-x64", linux: "linux-appimage-x64" };

function detectPlatform() {
  const hint = (navigator.userAgentData?.platform || navigator.userAgent || "").toLowerCase();
  if (hint.includes("android") || hint.includes("iphone") || hint.includes("ipad")) return null;
  if (hint.includes("mac")) return "mac";
  if (hint.includes("win")) return "windows";
  if (hint.includes("linux")) return "linux";
  return null;
}

function formatSize(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(0)} MB`;
}

function formatDate(iso) {
  return new Date(iso).toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function setupPrimaryButton(platform, release, assetUrls) {
  const button = document.getElementById("primary-download");
  const label = document.getElementById("primary-label");
  const meta = document.getElementById("primary-meta");
  if (!platform) return;

  document.querySelector(`.platform[data-platform="${platform}"]`)?.classList.add("is-current");
  label.textContent = `Download for ${PLATFORM_NAMES[platform]}`;

  const url = assetUrls[PRIMARY_ASSET[platform]];
  if (url) button.href = url;

  if (release) {
    const detail =
      platform === "mac" ? "Apple Silicon" : platform === "windows" ? "x64" : "AppImage";
    meta.textContent = `${release.tag_name} · ${detail} · other versions below`;
  }
}

async function loadRelease() {
  const platform = detectPlatform();
  // Name the visitor's platform right away; the exact file link follows the API.
  setupPrimaryButton(platform, null, {});
  try {
    const response = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const release = await response.json();

    const assetUrls = {};
    for (const [key, pattern] of Object.entries(ASSET_PATTERNS)) {
      const asset = release.assets.find((candidate) => pattern.test(candidate.name));
      if (!asset) continue;
      assetUrls[key] = asset.browser_download_url;
      for (const link of document.querySelectorAll(`[data-asset="${key}"]`)) {
        link.href = asset.browser_download_url;
        link.title = `${asset.name} · ${formatSize(asset.size)}`;
      }
    }

    const line = document.getElementById("release-line");
    const version = document.createElement("strong");
    version.textContent = release.tag_name;
    const notes = document.createElement("a");
    notes.href = release.html_url;
    notes.textContent = "Release notes";
    line.replaceChildren("Version ", version, ` · ${formatDate(release.published_at)} · `, notes);
    setupPrimaryButton(platform, release, assetUrls);
  } catch {
    // Leave the Releases-page fallbacks in place.
    if (platform) document.getElementById("primary-download").href = RELEASES_URL;
  }
}

loadRelease();
