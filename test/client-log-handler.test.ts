import assert from "node:assert/strict";
import { test } from "node:test";
import { createLogger, defineLoggerConfig, type LoggerConfigInput } from "../src/index.ts";
import { createClientLogHandler, createRateLimiter, type ClientLogHandlerOptions } from "../src/server/index.ts";

function setup(clientLogs: LoggerConfigInput["clientLogs"] = {}, options?: ClientLogHandlerOptions) {
  const lines: string[] = [];
  const config = defineLoggerConfig({ service: "shop", level: "trace", clientLogs });
  const logger = createLogger(config, { streams: [{ write: (line) => void lines.push(line) }] });
  const handler = createClientLogHandler({ logger, config, ...options });
  const post = async (body: BodyInit, headers: Record<string, string> = {}) =>
    (await handler(new Request("https://h.test/api/client-logs", { method: "POST", body, headers, duplex: "half" } as RequestInit))).status;
  return { post, lines, last: () => JSON.parse(lines.at(-1) ?? "null") };
}

test("writes a browser line and marks where it came from", async () => {
  const { post, last } = setup();
  assert.equal(await post(JSON.stringify({ level: "warn", msg: "hi", a: 1 }), { "user-agent": "iPhone" }), 200);
  assert.deepEqual([last().level, last().msg, last().source, last().a], ["warn", "[client] hi", "browser", 1]);
  assert.deepEqual(last().client, { userAgent: "iPhone", device: "mobile" });
});

test("a browser cannot write the fields the server owns", async () => {
  const { post, last } = setup();
  await post(JSON.stringify({ level: "nope", msg: "x", service: "evil", time: 1, source: "server", token: "t" }));
  assert.equal(last().level, "info");
  assert.equal(last().service, "shop");
  assert.equal(last().source, "browser");
  assert.notEqual(last().time, 1);
  assert.equal(last().token, "[REDACTED]");
});

test("caps strings, arrays, keys and depth, and keeps a longer stack", async () => {
  const { post, last } = setup({ limits: { maxStringLength: 10, maxStackLength: 50, maxArrayItems: 2, maxDepth: 2 } });
  await post(JSON.stringify({ msg: "m", a: "x".repeat(99), list: [1, 2, 3], error: { stack: "s".repeat(99), deep: { gone: 1 } } }));
  assert.equal(last().a.length, 10);
  assert.deepEqual(last().list, [1, 2]);
  assert.equal(last().error.stack.length, 50);
  assert.equal(last().error.deep, undefined);
});

test("rejects bad and oversized bodies without logging them", async () => {
  const { post, lines } = setup({ limits: { maxBodyBytes: 100 } });
  assert.equal(await post("not json"), 400);
  assert.equal(await post("[1]"), 400);
  assert.equal(await post(""), 400);
  // 60 characters, 120 bytes
  assert.equal(await post(JSON.stringify({ msg: "خ".repeat(60) })), 413);
  // no content-length
  assert.equal(await post(new Blob(["x".repeat(500)]).stream()), 413);
  assert.equal(lines.length, 0);
});

test("a forged x-forwarded-for does not get around the rate limit", async () => {
  const { post } = setup({ rateLimit: { limit: 1 } });
  assert.equal(await post("{}", { "x-forwarded-for": "1.1.1.1, 9.9.9.9" }), 200);
  assert.equal(await post("{}", { "x-forwarded-for": "2.2.2.2, 9.9.9.9" }), 429);
  assert.equal(await post("{}", { "x-forwarded-for": "8.8.8.8" }), 200);
});

test("the app can choose the rate limit key", async () => {
  const { post } = setup({ rateLimit: { limit: 1 } }, { getClientKey: (request) => request.headers.get("cf-connecting-ip") ?? "" });
  assert.equal(await post("{}", { "cf-connecting-ip": "a" }), 200);
  assert.equal(await post("{}", { "cf-connecting-ip": "b" }), 200);
  assert.equal(await post("{}", { "cf-connecting-ip": "a" }), 429);
});

test("the rate limiter starts again with a new window and stays bounded", () => {
  let time = 0;
  const limiter = createRateLimiter({ limit: 2, windowMs: 1000, maxKeys: 2, now: () => time });
  assert.deepEqual([limiter.allow("a"), limiter.allow("a"), limiter.allow("a")], [true, true, false]);
  time = 1000;
  assert.equal(limiter.allow("a"), true);
  assert.equal(limiter.allow("b"), true);
  assert.equal(limiter.allow("c"), true);
});

test("a limit of 0 lets nothing through", async () => {
  const { post, lines } = setup({ rateLimit: { limit: 0 } });
  assert.deepEqual([await post("{}"), await post("{}"), lines.length], [429, 429, 0]);
});

test("accepts any site by default, and only the listed sites when allowedOrigins is set", async () => {
  const open = setup();
  assert.equal(await open.post(JSON.stringify({ msg: "m" }), { origin: "https://other.test" }), 200);

  const { post, lines } = setup({ allowedOrigins: ["https://shop.test/", "https://admin.shop.test"] });
  assert.equal(await post(JSON.stringify({ msg: "m" }), { origin: "https://shop.test" }), 200);
  assert.equal(await post(JSON.stringify({ msg: "m" }), { origin: "https://admin.shop.test" }), 200);
  assert.equal(await post(JSON.stringify({ msg: "m" }), { origin: "https://evil.test" }), 403);
  assert.equal(await post(JSON.stringify({ msg: "m" }), { origin: "null" }), 403);
  assert.equal(await post(JSON.stringify({ msg: "m" })), 200, "no Origin: not from a page");
  assert.equal(lines.length, 3);
});

test("a refused origin does not use up the rate limit of the client", async () => {
  const { post } = setup({ allowedOrigins: ["https://shop.test"], rateLimit: { limit: 1 } });
  assert.equal(await post(JSON.stringify({ msg: "m" }), { origin: "https://evil.test" }), 403);
  assert.equal(await post(JSON.stringify({ msg: "m" }), { origin: "https://shop.test" }), 200);
});
