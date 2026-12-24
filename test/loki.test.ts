import assert from "node:assert/strict";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { createLogger, defineLoggerConfig } from "../src/index.ts";
import { createLokiStream, type LokiOptions } from "../src/loki.ts";

type Push = { streams: { stream: Record<string, string>; values: [string, string][] }[] };

/** A server that answers like the Loki push endpoint: `statuses` in order, then 204. */
async function setup(t: TestContext, statuses: number[] = [], options: Partial<LokiOptions> = {}) {
  const requests: { url?: string; headers: IncomingHttpHeaders; body: Push }[] = [];
  const errors: string[] = [];
  const server = createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    requests.push({ url: request.url, headers: request.headers, body: JSON.parse(text) });
    response.writeHead(statuses.shift() ?? 204).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());

  const stream = createLokiStream({
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    labels: { service: "shop" },
    intervalMs: 60_000,
    onError: (error) => errors.push(error.message),
    ...options,
  });
  const received = () => requests.flatMap((r) => r.body.streams.flatMap((s) => s.values.map(([, line]) => line)));
  return { stream, requests, errors, received };
}

test("pushes logger lines grouped by level, with nanosecond timestamps", async (t) => {
  const { stream, requests } = await setup(t);
  const logger = createLogger(defineLoggerConfig({ service: "shop", level: "info" }), { streams: [stream] });
  logger.info({ msg: "a" });
  logger.error({ msg: "b", token: "t" });
  logger.info({ msg: "a" });
  await stream.flush();

  assert.equal(requests.length, 1);
  assert.equal(requests[0]?.url, "/loki/api/v1/push");
  const streams = requests[0]?.body.streams ?? [];
  assert.deepEqual(streams.map((s) => s.stream), [{ service: "shop", level: "info" }, { service: "shop", level: "error" }]);
  assert.equal(JSON.parse(streams[1]?.values[0]?.[1] ?? "").token, "[REDACTED]");
  const times = streams[0]?.values.map(([time]) => time) ?? [];
  assert.match(times[0] ?? "", /^\d{19}$/);
  assert.notEqual(times[0], times[1]);
});

test("sends the credentials and the tenant", async (t) => {
  const { stream, requests } = await setup(t, [], { auth: { username: "u", password: "p" }, tenantId: "team" });
  stream.write("{}");
  await stream.flush();
  assert.equal(requests[0]?.headers.authorization, `Basic ${btoa("u:p")}`);
  assert.equal(requests[0]?.headers["x-scope-orgid"], "team");
});

test("sends on its own after the interval and when a batch is full", async (t) => {
  const timed = await setup(t, [], { intervalMs: 10 });
  timed.stream.write("a");
  const full = await setup(t, [], { batchSize: 2 });
  full.stream.write("a");
  full.stream.write("b");
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.deepEqual(timed.received(), ["a"]);
  assert.deepEqual(full.received(), ["a", "b"]);
});

test("keeps the lines and retries on 429 and 5xx", async (t) => {
  const { stream, requests, errors } = await setup(t, [503, 429]);
  stream.write("a");
  await stream.flush();
  stream.write("b");
  await stream.flush();
  await stream.flush();
  assert.deepEqual(requests.at(-1)?.body.streams[0]?.values.map(([, line]) => line), ["a", "b"]);
  assert.equal(errors.length, 2);
});

test("drops a batch Loki refuses, so it does not block the next one", async (t) => {
  const { stream, received, errors } = await setup(t, [400]);
  stream.write("bad");
  await stream.flush();
  stream.write("good");
  await stream.flush();
  assert.deepEqual(received(), ["bad", "good"]);
  assert.match(errors[0] ?? "", /400, dropped 1/);
});

test("bounds the memory while Loki is unreachable, and never throws", async (t) => {
  const { stream, received, errors } = await setup(t, [503], { maxQueue: 2 });
  for (const line of ["a", "b", "c", "d"]) stream.write(line);
  await stream.flush();
  await stream.flush();
  assert.deepEqual(received(), ["c", "d", "c", "d"]);
  assert.match(errors[0] ?? "", /dropped 2/);

  const offline = createLokiStream({
    url: "http://127.0.0.1:1",
    labels: {},
    onError: () => {
      throw new Error("bad handler");
    },
  });
  offline.write("x");
  await offline.flush();
});

test("fields named time and level do not change the timestamp or the level label", async (t) => {
  const { stream, requests } = await setup(t);
  const logger = createLogger(defineLoggerConfig({ level: "info" }), { streams: [stream] });
  logger.info({ time: 12.5, level: "user-7" }, "m");
  await stream.flush();
  const [pushed] = requests[0]?.body.streams ?? [];
  assert.equal(pushed?.stream.level, "info");
  assert.match(pushed?.values[0]?.[0] ?? "", /^\d{19}$/);
});

test("a redacted line keeps its level, and a level field never becomes a new label", async (t) => {
  const { stream, requests } = await setup(t);
  const logger = createLogger(defineLoggerConfig({ level: "info" }), { streams: [stream] });
  logger.warn({ password: "x", 7: "y" }, "integer-like key");
  logger.warn({ password: "x", level: "user-7" }, "own level");
  await stream.flush();
  const pushed = requests[0]?.body.streams ?? [];
  assert.deepEqual(pushed.map(({ stream: { level } }) => level), ["warn", "unknown"]);
  assert.match(pushed[0]?.values[0]?.[1] ?? "", /^\{"7":"y"/); // the line does not start with its level
});
