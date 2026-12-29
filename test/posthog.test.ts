import assert from "node:assert/strict";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { createLogger, defineLoggerConfig } from "../src/index.ts";
import { createPostHogStream, type PostHogOptions } from "../src/posthog.ts";

/** A server in place of PostHog: `statuses` in order, then 200. */
async function setup(t: TestContext, statuses: number[] = [], options: Partial<PostHogOptions> = {}) {
  const requests: { url?: string; headers: IncomingHttpHeaders; body: any }[] = [];
  const errors: string[] = [];
  const server = createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    requests.push({ url: request.url, headers: request.headers, body: JSON.parse(text) });
    response.writeHead(statuses.shift() ?? 200).end("{}");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const stream = createPostHogStream({
    projectKey: "phc_test",
    host: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    service: "shop",
    intervalMs: 60_000,
    onError: (error) => errors.push(error.message),
    ...options,
  });
  const attributes = () =>
    Object.fromEntries(
      requests[0]?.body.resourceLogs[0].scopeLogs[0].logRecords[0].attributes.map((a: { key: string; value: unknown }) => [a.key, a.value]),
    );
  return { stream, requests, errors, attributes };
}

test("posts to the PostHog logs endpoint with the project key, service and environment", async (t) => {
  const { stream, requests } = await setup(t, [], { environment: "production" });
  createLogger(defineLoggerConfig(), { streams: [stream] }).error({ msg: "pay failed" });
  await stream.flush();
  const [request] = requests;
  assert.equal(request?.url, "/i/v1/logs");
  assert.equal(request?.headers.authorization, "Bearer phc_test");
  assert.deepEqual(request?.body.resourceLogs[0].resource.attributes, [
    { key: "service.name", value: { stringValue: "shop" } },
    { key: "deployment.environment", value: { stringValue: "production" } },
  ]);
  const record = request?.body.resourceLogs[0].scopeLogs[0].logRecords[0];
  assert.deepEqual([record.severityText, record.severityNumber, record.body], ["error", 17, { stringValue: "pay failed" }]);
});

test("writes nested fields as dotted keys, and keeps the ids that link a person and a replay", async (t) => {
  const { stream, attributes, requests } = await setup(t);
  createLogger(defineLoggerConfig(), { streams: [stream] }).error({
    msg: "m",
    posthogDistinctId: "user-1",
    sessionId: "s-1",
    http: { request: { method: "GET" }, status: 502, ok: false },
    headers: { cookie: "sid=1" },
    items: ["a", { b: 1 }],
    empty: {},
    nothing: null,
  });
  await stream.flush();
  assert.deepEqual(attributes(), {
    service: { stringValue: "app" },
    posthogDistinctId: { stringValue: "user-1" },
    sessionId: { stringValue: "s-1" },
    "http.request.method": { stringValue: "GET" },
    "http.status": { intValue: "502" },
    "http.ok": { boolValue: false },
    "headers.cookie": { stringValue: "[REDACTED]" },
    items: { stringValue: '["a",{"b":1}]' },
    empty: { stringValue: "{}" },
  });
  assert.equal(requests[0]?.body.resourceLogs[0].resource.attributes.length, 1);
});

test("writes one attribute when a dotted key and a nested field have the same name", async (t) => {
  const { stream, requests } = await setup(t);
  stream.write('{"level":"info","msg":"m","a.b":1,"a":{"b":2}}');
  await stream.flush();
  assert.deepEqual(requests[0]?.body.resourceLogs[0].scopeLogs[0].logRecords[0].attributes, [{ key: "a.b", value: { intValue: "2" } }]);
});

test("cuts very deep fields into JSON text", async (t) => {
  const { stream, attributes } = await setup(t);
  let deep: object = { end: 1 };
  for (let i = 0; i < 12; i++) deep = { n: deep };
  stream.write(JSON.stringify({ level: "info", msg: "m", ...deep }));
  await stream.flush();
  assert.deepEqual(Object.keys(attributes()), [Array(9).fill("n").join(".")]);
});

test("sends a batch again after a 503, and drops it after a 401", async (t) => {
  const { stream, requests, errors } = await setup(t, [503, 401]);
  stream.write('{"level":"error","msg":"m"}');
  await stream.flush();
  await stream.flush();
  await stream.flush();
  assert.equal(requests.length, 2);
  assert.match(errors[0] ?? "", /503, will retry/);
  assert.match(errors[1] ?? "", /401, dropped 1 log line/);
});

test("reports a failure on the console by default", async (t) => {
  const error = t.mock.method(console, "error", () => {});
  const { stream } = await setup(t, [401], { onError: undefined });
  stream.write('{"level":"error","msg":"m"}');
  await stream.flush();
  assert.equal(error.mock.calls[0]?.arguments[0], "[posthog]");
});
