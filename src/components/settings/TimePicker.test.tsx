import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { setTimeFormat } from "../../lib/timeFormat";
import { TimePicker } from "./TimePicker";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/** Open the picker, type into one digit field, and press Set. */
async function typeInto(fieldIndex: number, text: string) {
  await page.getByTitle("Click to type").nth(fieldIndex).click();
  const input = page.getByRole("spinbutton");
  await userEvent.clear(input);
  await userEvent.type(input, `${text}{Enter}`);
  await page.getByRole("button", { name: "Set", exact: true }).click();
}

describe("TimePicker", () => {
  test("a typed hour and minute are saved (24-hour clock)", async () => {
    setTimeFormat("24h");
    const onChange = vi.fn();
    render(<TimePicker minutes={60} onChange={onChange} />);

    await page.getByRole("button", { name: "01:00" }).click();
    await typeInto(0, "22");
    expect(onChange).toHaveBeenLastCalledWith(22 * 60);
  });

  test("a typed minute keeps the hour", async () => {
    setTimeFormat("24h");
    const onChange = vi.fn();
    render(<TimePicker minutes={7 * 60} onChange={onChange} />);

    await page.getByRole("button", { name: "07:00" }).click();
    await typeInto(1, "45");
    expect(onChange).toHaveBeenLastCalledWith(7 * 60 + 45);
  });

  test("an out-of-range hour is ignored", async () => {
    setTimeFormat("24h");
    const onChange = vi.fn();
    render(<TimePicker minutes={60} onChange={onChange} />);

    await page.getByRole("button", { name: "01:00" }).click();
    await typeInto(0, "31");
    expect(onChange).not.toHaveBeenCalled();
  });

  test("on a 12-hour clock a typed hour follows AM/PM", async () => {
    setTimeFormat("12h");
    const onChange = vi.fn();
    render(<TimePicker minutes={14 * 60} onChange={onChange} />);

    await page.getByRole("button", { name: /2:00/ }).click();
    await typeInto(0, "9");
    expect(onChange).toHaveBeenLastCalledWith(21 * 60);
  });
});
