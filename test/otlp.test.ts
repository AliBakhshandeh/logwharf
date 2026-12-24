import assert from "node:assert/strict";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { createLogger, defineLoggerConfig } from "../src/index.ts";
import { createOtlpStream, type OtlpOptions } from "../src/otlp.ts";

/** A server that answers like an OTLP/HTTP collector: `statuses` in order, then 200. */
async function setup(t: TestContext, statuses: number[] = [], options: Partial<OtlpOptions> = {}) {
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
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const stream = createOtlpStream({
    url: `${base}/`,
    resource: { "service.name": "shop" },
    intervalMs: 60_000,
    onError: (error) => errors.push(error.message),
    ...options,
  });
  return { stream, requests, errors, base };
}

test("sends logger lines as OTLP log records, with severity, body, attributes and trace ids", async (t) => {
  const { stream, requests } = await setup(t, [], { headers: { Authorization: "Bearer test-token" } });
  const logger = createLogger(defineLoggerConfig({ service: "shop", level: "info" }), { streams: [stream] });
  logger.warn({ orderId: 42, ratio: 0.5, ok: true, cart: { items: ["a"] }, token: "t", trace_id: "0af7651916cd43dd8448eb211c80319c", spanId: "b7ad6b7169203331" }, "slow pay");
  await stream.flush();

  const [request] = requests;
  assert.equal(request?.url, "/v1/logs");
  assert.equal(request?.headers.authorization, "Bearer test-token");
  const resourceLog = request?.body.resourceLogs[0];
  assert.deepEqual(resourceLog.resource.attributes, [{ key: "service.name", value: { stringValue: "shop" } }]);
  const record = resourceLog.scopeLogs[0].logRecords[0];
  assert.deepEqual([record.severityText, record.severityNumber, record.body], ["warn", 13, { stringValue: "slow pay" }]);
  assert.deepEqual([record.traceId, record.spanId], ["0af7651916cd43dd8448eb211c80319c", "b7ad6b7169203331"]);
  assert.match(record.timeUnixNano, /^\d{19}$/);
  const attributes = Object.fromEntries(record.attributes.map((a: { key: string; value: unknown }) => [a.key, a.value]));
  assert.deepEqual(attributes.orderId, { intValue: "42" });
  assert.deepEqual(attributes.ratio, { doubleValue: 0.5 });
  assert.deepEqual(attributes.ok, { boolValue: true });
  assert.deepEqual(attributes.token, { stringValue: "[REDACTED]" });
  assert.deepEqual(attributes.cart, { kvlistValue: { values: [{ key: "items", value: { arrayValue: { values: [{ stringValue: "a" }] } } }] } });
  assert.equal(attributes.level, undefined);
});

test("retries a 503, and sends a line that is not JSON as its body", async (t) => {
  const { stream, requests, errors } = await setup(t, [503]);
  stream.write('{"level":"error","time":1,"msg":"m"}\n');
  stream.write("plain text\n");
  await stream.flush();
  assert.equal(requests.length, 1);
  assert.match(errors[0] ?? "", /503, will retry/);
  await stream.flush();
  const records = requests[1]?.body.resourceLogs[0].scopeLogs[0].logRecords;
  assert.deepEqual([records[0].severityNumber, records[1].body], [17, { stringValue: "plain text" }]);
});

test("takes ids in capitals, keeps other ids as attributes, and keeps a msg that is not text", async (t) => {
  const { stream, requests } = await setup(t);
  stream.write('{"level":"info","msg":{"a":1},"trace_id":"0AF7651916CD43DD8448EB211C80319C","spanId":"123"}');
  stream.write('{"level":"info"}');
  await stream.flush();
  const [record, recordWithoutMsg] = requests[0]?.body.resourceLogs[0].scopeLogs[0].logRecords ?? [];
  assert.deepEqual([record.traceId, record.spanId], ["0af7651916cd43dd8448eb211c80319c", undefined]);
  assert.deepEqual(record.attributes, [{ key: "spanId", value: { stringValue: "123" } }]);
  assert.deepEqual([record.body, recordWithoutMsg.body], [{ stringValue: '{"a":1}' }, { stringValue: "" }]);
});

test("keeps an endpoint that already ends with /v1/logs", async (t) => {
  const { requests, base } = await setup(t);
  const stream = createOtlpStream({ url: `${base}/v1/logs`, resource: {}, intervalMs: 60_000 });
  stream.write('{"level":"info","msg":"m"}');
  await stream.flush();
  assert.equal(requests[0]?.url, "/v1/logs");
});

test("sends a whole number that does not fit 64 bits as a double", async (t) => {
  const { stream, requests } = await setup(t);
  stream.write('{"level":"info","msg":"m","a":1e30,"b":-1e19,"c":42}');
  await stream.flush();
  assert.deepEqual(requests[0]?.body.resourceLogs[0].scopeLogs[0].logRecords[0].attributes, [
    { key: "a", value: { doubleValue: 1e30 } },
    { key: "b", value: { doubleValue: -1e19 } },
    { key: "c", value: { intValue: "42" } },
  ]);
});

test("fields named time and level do not change the timestamp or the severity", async (t) => {
  const { stream, requests } = await setup(t);
  const logger = createLogger(defineLoggerConfig({ level: "info" }), { streams: [stream] });
  logger.warn({ time: 12.5, level: "user-7" }, "m");
  await stream.flush();
  const record = requests[0]?.body.resourceLogs[0].scopeLogs[0].logRecords[0];
  assert.deepEqual([record.severityText, record.severityNumber], ["warn", 13]);
  assert.match(record.timeUnixNano, /^\d{19}$/);
});

test("a redacted line with an integer-like key keeps its severity", async (t) => {
  const { stream, requests } = await setup(t);
  const logger = createLogger(defineLoggerConfig({ level: "info" }), { streams: [stream] });
  logger.warn({ password: "x", 7: "y" }, "m");
  await stream.flush();
  const record = requests[0]?.body.resourceLogs[0].scopeLogs[0].logRecords[0];
  assert.deepEqual([record.severityText, record.severityNumber], ["warn", 13]);
});
