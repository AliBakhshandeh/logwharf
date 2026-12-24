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

test("a cut line keeps the stack of a plain error and the number of dropped lines", async () => {
  const limited = createLogger(defineLoggerConfig({ clientLogs: { rateLimit: { limit: 1, windowMs: 50 } } }));
  limited.error("sent");
  limited.error("held back");
  await new Promise((resolve) => setTimeout(resolve, 60));
  const largeError = new TypeError("big");
  largeError.stack = "s".repeat(9_000);
  limited.error(largeError);
  const body = await sent();
  assert.deepEqual([body.msg, body.type, body.stack.length, body.dropped, body.truncated], ["big", "TypeError", 4000, 1, true]);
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

test("prints the level name, not pino's number", () => {
  logger.error({ msg: "m" });
  assert.equal(printed[0]?.level, "error");
});

test("adds the context fields, after the call's fields and child bindings", async () => {
  const withContext = createLogger(defineLoggerConfig(), { context: () => ({ release: "1.4.2", userId: "u1", token: "t" }) });
  withContext.error({ msg: "m", userId: "own" });
  const body = await sent();
  assert.deepEqual([body.release, body.userId, body.token], ["1.4.2", "own", "[REDACTED]"]);
  withContext.child({ release: "child" }).error({ msg: "m" });
  assert.equal((await sent()).release, "child");
});

test("sends only the share of a level that sampleRates allows, and still prints every line", (t) => {
  const sampled = createLogger(defineLoggerConfig({ level: "info", clientLogs: { sampleRates: { info: 0.25 } } }));
  const random = t.mock.method(Math, "random", () => 0.5);
  sampled.info({ msg: "left out" });
  assert.equal(beacons.length, 0);
  random.mock.mockImplementation(() => 0.1);
  sampled.info({ msg: "kept" });
  sampled.error({ msg: "errors are not sampled" });
  assert.equal(beacons.length, 2);
  assert.equal(printed.length, 3);
});

test("sends no breadcrumbs by default, and keeps the logger's level", () => {
  const plain = createLogger(defineLoggerConfig({ level: "warn" }));
  plain.debug({ msg: "step" });
  plain.error({ msg: "boom" });
  assert.equal(plain.level, "warn");
  assert.deepEqual(printed.map((line) => line.msg), ["boom"]);
});

test("with breadcrumbs, sends the last lines before an error, and keeps lines below level out of the console", async () => {
  const withCrumbs = createLogger(defineLoggerConfig({ level: "warn", clientLogs: { breadcrumbs: 2 } }));
  withCrumbs.debug({ msg: "opened cart", password: "p" });
  withCrumbs.info({ msg: "added item" });
  withCrumbs.warn({ msg: "slow price" });
  assert.deepEqual(printed.map((line) => line.msg), ["slow price"]);
  assert.equal(beacons.length, 1);

  withCrumbs.error({ msg: "pay failed" });
  const body = await sent();
  assert.deepEqual(
    body.breadcrumbs.map((line: Line) => [line.level, line.msg]),
    [["info", "added item"], ["warn", "slow price"]],
  );
  withCrumbs.error({ msg: "again" });
  assert.equal((await sent()).breadcrumbs, undefined);

  withCrumbs.debug({ msg: "secret step", password: "p" });
  withCrumbs.fatal({ msg: "down" });
  assert.equal((await sent()).breadcrumbs[0].password, "[REDACTED]");
});

test("sends every repeat by default", () => {
  const plain = createLogger(defineLoggerConfig());
  for (let i = 0; i < 3; i += 1) plain.error({ msg: "boom" });
  assert.equal(beacons.length, 3);
});

test("with dedupe, sends a repeated line once per window, then how many repeats it stood for", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const deduped = createLogger(defineLoggerConfig({ clientLogs: { dedupe: true, rateLimit: { windowMs: 10_000 } } }));
  for (let i = 0; i < 4; i += 1) deduped.error({ msg: "boom", error: { message: "x" } });
  deduped.error({ msg: "boom", error: { message: "other" } });
  assert.equal(beacons.length, 2);
  assert.equal(printed.length, 5);

  t.mock.timers.tick(10_000);
  deduped.error({ msg: "boom", error: { message: "x" } });
  const body = await sent();
  assert.deepEqual([beacons.length, body.repeated], [3, 3]);
  deduped.error({ msg: "boom", error: { message: "x" } });
  assert.equal(beacons.length, 3);
});

test("keeps the newest breadcrumbs when there are more than the route accepts", async () => {
  const withCrumbs = createLogger(defineLoggerConfig({ clientLogs: { breadcrumbs: 5, limits: { maxArrayItems: 2 } } }));
  for (const step of [1, 2, 3]) withCrumbs.info(`step ${step}`);
  withCrumbs.error("boom");
  assert.deepEqual((await sent()).breadcrumbs.map((line: Line) => line.msg), ["step 2", "step 3"]);
});

test("drops the oldest breadcrumbs, not the fields of the error, when the line is too large", async () => {
  const withCrumbs = createLogger(defineLoggerConfig({ clientLogs: { breadcrumbs: 20 } }));
  for (let step = 1; step <= 20; step += 1) withCrumbs.info({ note: "n".repeat(600) }, `step ${step}`);
  withCrumbs.error({ orderId: 7 }, "boom");
  const body = await sent();
  assert.ok((beacons.at(-1)?.body.size ?? Infinity) <= 8192);
  assert.deepEqual([body.orderId, body.truncated, body.breadcrumbs.at(-1).msg], [7, undefined, "step 20"]);
  assert.ok(body.breadcrumbs.length > 1 && body.breadcrumbs.length < 20);
});
