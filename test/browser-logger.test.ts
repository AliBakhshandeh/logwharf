import "./browser-build.ts";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

type Line = Record<string, any>;
const printed: Line[] = [];
const beacons: { url: string; body: Blob }[] = [];
const fetches: string[] = [];
const fetchOptions: (RequestInit | undefined)[] = [];
const browser = {
  userAgent: "iPhone",
  onLine: true,
  sendBeacon: ((url: string, body: Blob) => beacons.push({ url, body }) > 0) as unknown,
};

Object.defineProperty(globalThis, "window", { value: {} });
Object.defineProperty(globalThis, "navigator", { value: browser });
for (const method of ["debug", "info", "warn"] as const) console[method] = (_tag: string, line: Line) => void printed.push(line);
const acceptBeacon = browser.sendBeacon;

const { createLogger, defineLoggerConfig } = await import("../src/index.ts");
const logger = createLogger(defineLoggerConfig({ service: "shop", level: "warn", basePath: "/app" }));
const sent = async (): Promise<Line> => JSON.parse((await beacons.at(-1)?.body.text()) ?? "null");

beforeEach(() => {
  printed.length = beacons.length = fetches.length = fetchOptions.length = 0;
  browser.sendBeacon = acceptBeacon;
  globalThis.fetch = async (url, options) => {
    fetches.push(String(url));
    fetchOptions.push(options);
    return new Response();
  };
});

test("prints the line and sends it with the browser context", async () => {
  logger.info({ msg: "hidden" });
  assert.equal(beacons.length, 0);
  logger.error({ msg: "boom", a: 1 });
  assert.equal(printed[0]?.msg, "boom");
  assert.equal(beacons[0]?.url, "/app/api/client-logs");
  const body = await sent();
  assert.equal(body.level, "error");
  assert.equal(body.a, 1);
  assert.equal(body.client.device, "mobile");
});

test("sends to the route from the config", () => {
  createLogger(defineLoggerConfig({ basePath: "/app", clientLogs: { path: "/internal/logs" } })).error({ msg: "m" });
  assert.equal(beacons[0]?.url, "/app/internal/logs");
});

test("sends to a full URL as it is, without cookies", () => {
  createLogger(defineLoggerConfig({ basePath: "/app", clientLogs: { path: "https://api.test/logs" } })).error({ msg: "m" });
  assert.deepEqual(fetches, ["https://api.test/logs"]);
  assert.equal(fetchOptions[0]?.credentials, "omit");
  assert.equal(beacons.length, 0);
});

test("redacts before anything leaves the browser", async () => {
  logger.error({ msg: "m", password: "p1", headers: { authorization: "Bearer s" } });
  assert.equal((await sent()).password, "[REDACTED]");
  assert.equal((await sent()).headers.authorization, "[REDACTED]");
  assert.equal(printed[0]?.password, "[REDACTED]");
});

test("sends child bindings, the second argument and plain errors", async () => {
  logger.child({ orderId: 7 }).error({ a: 1 }, "text %s", "x");
  const body = await sent();
  assert.deepEqual([body.orderId, body.a, body.msg], [7, 1, "text x"]);

  logger.error(new Error("plain"));
  assert.equal((await sent()).msg, "plain");
  assert.match((await sent()).stack, /plain/);
});

test("never throws on circular objects and BigInt", async () => {
  const value: Line = { msg: "c", big: 1n };
  value.self = value;
  assert.doesNotThrow(() => logger.error(value));
  assert.equal((await sent()).msg, "c");
  assert.equal((await sent()).big, "1");
});

test("cuts a line over the body limit instead of losing it", async () => {
  logger.error({ msg: "big", blob: "خ".repeat(9_000), error: { message: "why", stack: "s".repeat(9_000) } });
  const body = await sent();
  assert.ok((beacons[0]?.body.size ?? Infinity) <= 8192);
  assert.equal(body.truncated, true);
  assert.equal(body.error.message, "why");
  assert.equal(body.error.stack.length, 4000);
});

test("falls back to fetch when the beacon is refused, and swallows a failed fetch", async () => {
  const unhandled: unknown[] = [];
  process.on("unhandledRejection", (reason) => unhandled.push(reason));
  browser.sendBeacon = () => false;
  logger.error({ msg: "m" });
  assert.deepEqual(fetches, ["/app/api/client-logs"]);

  browser.sendBeacon = undefined;
  globalThis.fetch = async () => {
    throw new TypeError("offline");
  };
  logger.error({ msg: "m" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(unhandled, []);
});

test("sends the same session id with every line of the page", async () => {
  logger.error("one");
  const first = (await sent()).client.sessionId;
  logger.error("two");
  assert.equal(typeof first, "string");
  assert.equal((await sent()).client.sessionId, first);
});

test("stops sending above the rate limit and reports how many lines it held back", async () => {
  const limited = createLogger(defineLoggerConfig({ clientLogs: { rateLimit: { limit: 2, windowMs: 50 } } }));
  for (const n of [1, 2, 3, 4]) limited.error({ msg: `m${n}` });
  assert.equal(printed.length, 4);
  assert.equal(beacons.length, 2);
  assert.equal((await sent()).dropped, undefined);

  await new Promise((resolve) => setTimeout(resolve, 60));
  limited.error({ msg: "after" });
  assert.deepEqual([(await sent()).msg, (await sent()).dropped], ["after", 2]);
  limited.error({ msg: "next" });
  assert.equal((await sent()).dropped, undefined);
});
