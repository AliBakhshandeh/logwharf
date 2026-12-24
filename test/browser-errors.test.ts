import "./browser-build.ts";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

type Line = Record<string, any>;
const beacons: Blob[] = [];
const stored = new Map<string, string>();
const page = new EventTarget();

Object.defineProperty(globalThis, "window", { value: page });
Object.defineProperty(globalThis, "navigator", {
  value: { userAgent: "Mac", onLine: true, sendBeacon: (_url: string, body: Blob) => beacons.push(body) > 0 },
});
Object.defineProperty(globalThis, "sessionStorage", {
  value: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) },
});
console.warn = () => {};

const { configureLogger } = await import("../src/index.ts");
const sent = async (): Promise<Line> => JSON.parse((await beacons.at(-1)?.text()) ?? "null");

function fire(type: string, fields: object) {
  page.dispatchEvent(Object.assign(new Event(type), fields));
}

beforeEach(() => {
  beacons.length = 0;
});

test("captures nothing by default", () => {
  configureLogger({ level: "error" });
  fire("error", { error: new Error("boom"), message: "boom" });
  assert.equal(beacons.length, 0);
});

test("logs an uncaught error with its location when captureErrors is on", async () => {
  configureLogger({ level: "error", clientLogs: { captureErrors: true } });
  fire("error", { error: new Error("boom"), message: "boom", filename: "https://shop.test/app.js", lineno: 3, colno: 9 });
  const body = await sent();
  assert.deepEqual([body.msg, body.uncaught, body.error.message], ["Uncaught error", "error", "boom"]);
  assert.match(body.error.stack, /boom/);
  assert.deepEqual(body.location, { file: "https://shop.test/app.js", line: 3, column: 9 });
});

test("logs an error event without an Error object, such as a cross-origin script error", async () => {
  fire("error", { error: null, message: "Script error." });
  const body = await sent();
  assert.equal(body.error.message, "Script error.");
  assert.equal(body.location, undefined);
});

test("logs an unhandled promise rejection", async () => {
  fire("unhandledrejection", { reason: new TypeError("no data") });
  const body = await sent();
  assert.deepEqual([body.msg, body.uncaught, body.error.name, body.error.message], ["Unhandled promise rejection", "promise", "TypeError", "no data"]);
});

test("stops when a later configureLogger turns captureErrors off", () => {
  configureLogger({ level: "error", clientLogs: { captureErrors: false } });
  fire("error", { error: new Error("boom"), message: "boom" });
  fire("unhandledrejection", { reason: new Error("no") });
  assert.equal(beacons.length, 0);
});

test("keeps the session id of the tab in sessionStorage", async () => {
  configureLogger({ level: "error" });
  const { logger } = await import("../src/index.ts");
  logger.error("m");
  const id = (await sent()).client.sessionId;
  assert.equal(typeof id, "string");
  assert.equal(stored.get("logwharf.session"), id);
});

test("keeps lines while offline and sends them when the browser is back online", async () => {
  configureLogger({ level: "error" });
  const { logger } = await import("../src/index.ts");
  const nav = navigator as unknown as { onLine: boolean };
  nav.onLine = false;
  logger.error("one");
  logger.error("two");
  assert.equal(beacons.length, 0);

  nav.onLine = true;
  fire("online", {});
  assert.equal(beacons.length, 2);
  const first = JSON.parse(await beacons[0]!.text());
  assert.equal(first.msg, "one");
  assert.equal(typeof first.delayedMs, "number");
});

test("keeps at most offlineQueue lines and reports the ones it dropped", async () => {
  configureLogger({ level: "error", clientLogs: { offlineQueue: 2 } });
  const { logger } = await import("../src/index.ts");
  const nav = navigator as unknown as { onLine: boolean };
  nav.onLine = false;
  for (const msg of ["a", "b", "c"]) logger.error(msg);
  nav.onLine = true;
  fire("online", {});
  const sentLines = await Promise.all(beacons.map(async (body) => JSON.parse(await body.text())));
  assert.deepEqual(sentLines.map((line) => [line.msg, line.dropped]), [["b", 1], ["c", undefined]]);
});

test("keeps a line whose request failed, and keeps nothing with offlineQueue 0", async () => {
  const nav = navigator as unknown as { sendBeacon: unknown };
  const beacon = nav.sendBeacon;
  nav.sendBeacon = () => false;
  globalThis.fetch = async () => {
    throw new TypeError("network down");
  };
  configureLogger({ level: "error", clientLogs: { offlineQueue: 0 } });
  const { logger } = await import("../src/index.ts");
  logger.error("not kept");
  configureLogger({ level: "error" });
  logger.error("kept");
  await new Promise((resolve) => setTimeout(resolve, 10));

  nav.sendBeacon = beacon;
  fire("online", {});
  assert.equal(beacons.length, 1);
  assert.equal((await sent()).msg, "kept");
});

test("sends the held lines after a later request succeeds, without an online event", async () => {
  const received: Line[] = [];
  let isServerDown = true;
  globalThis.fetch = async (_url, options) => {
    if (isServerDown) throw new TypeError("network down");
    received.push(JSON.parse(await new Response(options?.body).text()));
    return new Response();
  };
  configureLogger({ level: "error", clientLogs: { path: "https://api.test/logs" } });
  const { logger } = await import("../src/index.ts");
  const waitMs = (durationMs: number) => new Promise((resolve) => setTimeout(resolve, durationMs));
  logger.error("held");
  await waitMs(60);
  fire("online", {});
  await waitMs(10);
  isServerDown = false;
  logger.error("later");
  await waitMs(10);
  assert.deepEqual(received.map((line) => line.msg), ["later", "held"]);
  assert.ok(received[1]?.delayedMs >= 60, "counts from the first attempt");
});
