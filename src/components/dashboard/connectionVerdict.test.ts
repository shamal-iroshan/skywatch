import { expect, test } from "vitest";
import { connectionVerdict } from "./connectionVerdict";

test("not online passes the state straight through", () => {
  expect(connectionVerdict("connecting", 40, 100)).toBe("connecting");
  expect(connectionVerdict("unreachable", 40, 100)).toBe("unreachable");
});

test("healthy figures read as good", () => {
  expect(connectionVerdict("online", 45, 99.8)).toBe("good");
  expect(connectionVerdict("online", null, 100)).toBe("good");
});

test("no ping reading yet is not judged", () => {
  expect(connectionVerdict("online", null, 0)).toBe("good");
  expect(connectionVerdict("online", null, null)).toBe("good");
});

test("dropped pings or high latency read as fair, heavy loss as poor", () => {
  expect(connectionVerdict("online", 45, 96)).toBe("fair");
  expect(connectionVerdict("online", 180, 100)).toBe("fair");
  expect(connectionVerdict("online", 45, 80)).toBe("poor");
});
