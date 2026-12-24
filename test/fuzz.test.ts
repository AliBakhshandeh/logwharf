// Property-based tests: fast-check makes up the input, and on a failure prints the smallest input that fails and its seed.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import * as fc from "fast-check";
import { pino } from "pino";
import { createLogger, defineLoggerConfig } from "../src/index.ts";
import { createLineRedactor } from "../src/redact.ts";
import { sanitizeClientLog } from "../src/sanitize.ts";
import { createClientLogHandler } from "../src/server/index.ts";
import { safeStringify } from "../src/stringify.ts";

const SECRET = "s3cr3t-value";
const anything = fc.anything({ withBigInt: true, withDate: true, withMap: true, withSet: true, withNullPrototype: true });

function setup() {
  // Thousands of made-up lines on stdout would hide the test report.
  mock.method(pino, "destination", () => ({ write() {} }));
  const lines: string[] = [];
  const config = defineLoggerConfig({ service: "shop", level: "trace", clientLogs: { rateLimit: { limit: 1e9 } } });
  const logger = createLogger(config, { streams: [{ write: (line) => void lines.push(line) }] });
  return { lines, logger, config, handler: createClientLogHandler({ logger, config }) };
}

/** A sensitive key in any letter case. */
const sensitiveKey = fc
  .constantFrom("authorization", "set-cookie", "accessToken", "refresh_token", "password", "apiKey", "nationalCode")
  .chain((key) => fc.array(fc.boolean(), { minLength: key.length, maxLength: key.length }).map((upper) => [...key].map((c, i) => (upper[i] ? c.toUpperCase() : c.toLowerCase())).join("")));

test("a secret under a sensitive key never leaves the redactor, wherever it is", async () => {
  const redact = createLineRedactor(["nationalCode"]);
  const path = fc.array(fc.oneof(fc.string(), fc.constant(0)), { maxLength: 6 });
  await fc.assert(
    fc.property(sensitiveKey, path, fc.dictionary(fc.string(), fc.jsonValue()), (key, parents, other) => {
      let value: unknown = { ...other, [key]: { nested: [SECRET] } };
      for (const parent of parents) value = parent === 0 ? [value] : { [parent]: value };
      const out = redact(`${JSON.stringify({ value })}\n`);
      assert.ok(!out.includes(SECRET), out);
      assert.ok(out.endsWith("}\n"));
      JSON.parse(out);
    }),
  );
});

test("a redacted line is still valid JSON, also with secrets in URLs", async () => {
  const redact = createLineRedactor();
  const url = fc.tuple(fc.string(), fc.constantFrom("?token=", "&code=", "#id_token=", "://user:"), fc.string()).map(([a, b, c]) => `${a}${b}${c}@h`);
  await fc.assert(fc.property(fc.array(fc.oneof(url, fc.jsonValue())), (value) => void JSON.parse(redact(JSON.stringify(value)))));
});

test("safeStringify takes any value, also a circular one", async () => {
  await fc.assert(
    fc.property(fc.dictionary(fc.string(), anything), (value) => {
      JSON.parse(safeStringify(value));
      const circular: Record<string, unknown> = { value };
      circular.self = circular;
      JSON.parse(safeStringify(circular));
    }),
  );
});

test("the logger never throws into the app, and writes one JSON line per call", async () => {
  const { lines, logger } = setup();
  await fc.assert(
    fc.property(anything, fc.string(), (value, msg) => {
      lines.length = 0;
      logger.info(value as object, msg);
      logger.child({ value }).error({ value }, msg);
      assert.equal(lines.length, 2);
      for (const line of lines) JSON.parse(line);
    }),
  );
});

test("the route answers any body, and the browser never sets the fields the server owns", async () => {
  const { lines, handler } = setup();
  const key = fc.oneof(fc.constantFrom("level", "msg", "service", "source", "time", "client", "stack", "__proto__"), fc.string());
  const body = fc.oneof(fc.string(), fc.uint8Array(), fc.json(), fc.dictionary(key, fc.jsonValue()).map((value) => JSON.stringify(value)));
  await fc.assert(
    fc.asyncProperty(body, async (body) => {
      lines.length = 0;
      const { status } = await handler(new Request("https://h.test/api/client-logs", { method: "POST", body: body as BodyInit }));
      assert.ok(status === 200 || status === 400, String(status));
      assert.equal(lines.length, status === 200 ? 1 : 0);
      for (const line of lines) {
        const { service, source, msg } = JSON.parse(line);
        assert.deepEqual([service, source], ["shop", "browser"]);
        assert.ok(msg.startsWith("[client] "));
      }
    }),
  );
});

test("a sanitized browser line stays inside the limits", async () => {
  const limits = { ...defineLoggerConfig({ service: "shop" }).clientLogs.limits, maxKeys: 3, maxArrayItems: 2, maxDepth: 3, maxStringLength: 5, maxStackLength: 8, maxMsgLength: 4 };
  const check = (value: unknown, key: string, depth: number): void => {
    if (typeof value === "string") assert.ok(value.length <= (key === "stack" ? 8 : 5));
    if (typeof value !== "object" || value === null) return;
    assert.ok(depth < 3);
    if (Array.isArray(value)) assert.ok(value.length <= 2);
    else assert.ok(Object.keys(value).length <= 3);
    for (const [child, item] of Object.entries(value)) check(item, Array.isArray(value) ? "" : child, depth + 1);
  };
  await fc.assert(
    fc.property(fc.dictionary(fc.oneof(fc.constant("stack"), fc.string()), fc.jsonValue({ maxDepth: 6 })), fc.string(), (fields, msg) => {
      const log = sanitizeClientLog({ ...fields, msg }, limits);
      assert.ok(log && log.msg.length <= 4);
      check(log.fields, "", 0);
    }),
  );
});
