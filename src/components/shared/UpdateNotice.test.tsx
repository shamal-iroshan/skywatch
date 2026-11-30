import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render } from "vitest-browser-react";
import { page } from "vitest/browser";
import type { UpdateState } from "@core/updateCheck";
import { TooltipProvider } from "../ui/tooltip";
import { UpdateButton, UpdateDialog } from "./UpdateNotice";

const state: UpdateState = {
  enabled: true,
  current: "1.0.1",
  latest: "1.1.0",
  available: true,
  skipped: false,
};

const originalHost = window.skywatch;
afterEach(() => {
  cleanup();
  window.skywatch = originalHost;
});

function withHost() {
  const openProjectLink = vi.fn();
  window.skywatch = { openProjectLink } as unknown as typeof window.skywatch;
  return openProjectLink;
}

describe("UpdateDialog", () => {
  test("names both versions", async () => {
    render(<UpdateDialog state={state} open onClose={() => {}} onSkip={() => {}} />);
    await expect.element(page.getByText("Skywatch v1.1.0 is available")).toBeInTheDocument();
    await expect.element(page.getByText(/You're on v1\.0\.1/)).toBeInTheDocument();
  });

  test("opens with Download focused, so Enter never skips a release", async () => {
    render(<UpdateDialog state={state} open onClose={() => {}} onSkip={() => {}} />);
    await expect.element(page.getByRole("button", { name: "Download" })).toHaveFocus();
  });

  test("Download opens the download page and closes", async () => {
    const openProjectLink = withHost();
    const onClose = vi.fn();
    render(<UpdateDialog state={state} open onClose={onClose} onSkip={() => {}} />);
    await page.getByRole("button", { name: "Download" }).click();
    expect(openProjectLink).toHaveBeenCalledWith("download");
    expect(onClose).toHaveBeenCalled();
  });

  test("Skip this version skips exactly that release", async () => {
    const onSkip = vi.fn();
    const onClose = vi.fn();
    render(<UpdateDialog state={state} open onClose={onClose} onSkip={onSkip} />);
    await page.getByRole("button", { name: "Skip this version" }).click();
    expect(onSkip).toHaveBeenCalledWith("1.1.0");
    expect(onClose).toHaveBeenCalled();
  });

  test("Later only closes", async () => {
    const onSkip = vi.fn();
    const onClose = vi.fn();
    render(<UpdateDialog state={state} open onClose={onClose} onSkip={onSkip} />);
    await page.getByRole("button", { name: "Later" }).click();
    expect(onClose).toHaveBeenCalled();
    expect(onSkip).not.toHaveBeenCalled();
  });
});

describe("UpdateButton", () => {
  test("names the new version and opens the popup", async () => {
    const onOpen = vi.fn();
    render(
      <TooltipProvider>
        <UpdateButton state={state} onOpen={onOpen} />
      </TooltipProvider>,
    );
    await page.getByRole("button", { name: "Update available: v1.1.0" }).click();
    expect(onOpen).toHaveBeenCalled();
  });
});
