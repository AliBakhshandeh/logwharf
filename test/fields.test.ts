import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defineLoggerConfig,
  detectLogDevice,
  errorToLogContext,
  getApiClientErrorLogLevel,
  getClientRequestLogContext,
  getEventLogContext,
  getRequestLogContext,
} from "../src/index.ts";

test("errorToLogContext keeps system fields and the cause chain", () => {
  const root = Object.assign(new Error("refused"), { code: "ECONNREFUSED", errno: -61, syscall: "connect" });
  const context = errorToLogContext(new Error("fetch failed", { cause: root }));
  assert.equal(context.message, "fetch failed");
  assert.equal(context.cause?.code, "ECONNREFUSED");
  assert.equal(context.cause?.errno, -61);
  assert.equal(context.cause?.syscall, "connect");
});

test("errorToLogContext stops on a cause that points to itself, and accepts non-errors", () => {
  const error = new Error("loop");
  error.cause = error;
  assert.doesNotThrow(() => JSON.stringify(errorToLogContext(error)));
  assert.deepEqual(errorToLogContext("text"), { name: "UnknownError", message: "text" });
});

test("errorToLogContext keeps the fields of plain objects and of the errors in an AggregateError", () => {
  const plainObject = errorToLogContext({ message: "duplicate key", code: "23505", password: "p" });
  assert.deepEqual(JSON.parse(JSON.stringify(plainObject)), { name: "UnknownError", message: "duplicate key", code: "23505" });
  assert.deepEqual([errorToLogContext({}).message, errorToLogContext(null).message], ["Unknown error", "Unknown error"]);

  const refused = Object.assign(new Error("refused"), { code: "ECONNREFUSED" });
  const { errors } = JSON.parse(JSON.stringify(errorToLogContext(new AggregateError([refused, "text"], "all failed"))));
  assert.deepEqual([errors[0].message, errors[0].code, errors[1]], ["refused", "ECONNREFUSED", "text"]);
  assert.deepEqual(errorToLogContext({ message: "invalid", errors: { email: ["taken"] } }).errors, { email: ["taken"] });
});

test("errorToLogContext stops on an AggregateError that contains itself", () => {
  const aggregateError = new AggregateError([], "loop");
  aggregateError.errors.push(aggregateError);
  assert.doesNotThrow(() => JSON.stringify(errorToLogContext(aggregateError)));
});

test("request helpers describe the url and the method", () => {
  const received = getRequestLogContext(new Request("https://h.test/a?b=1", { method: "post", headers: { "user-agent": "iPhone" } }));
  assert.equal(received.url.pathname, "/a");
  assert.equal(received.http.request.method, "POST");
  assert.equal(received.client.device, "mobile");
  assert.equal(getClientRequestLogContext("/relative", "get").url.pathname, "/relative");
});

test("getApiClientErrorLogLevel is error from 500 and warn below it", () => {
  assert.deepEqual([499, 500, 503].map(getApiClientErrorLogLevel), ["warn", "error", "error"]);
});

test("getEventLogContext describes an event, with an outcome only when there is one", () => {
  assert.deepEqual(getEventLogContext("order", "created", "success"), { event: { category: "order", action: "created", outcome: "success" } });
  assert.deepEqual(getEventLogContext("order", "created"), { event: { category: "order", action: "created" } });
});

test("detectLogDevice", () => {
  assert.equal(detectLogDevice("Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari/537.36"), "mobile");
  assert.equal(detectLogDevice("Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X)"), "mobile");
  assert.equal(detectLogDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"), "desktop");
  assert.equal(detectLogDevice(null), "desktop");
});

test("defineLoggerConfig merges nested values with the defaults", () => {
  const config = defineLoggerConfig({ basePath: "/app/", clientLogs: { limits: { maxKeys: 1 } } });
  assert.equal(config.basePath, "/app");
  assert.equal(config.clientLogs.limits.maxKeys, 1);
  assert.equal(config.clientLogs.limits.maxBodyBytes, 8192);
  assert.equal(config.clientLogs.path, "/api/client-logs");
});

test("defineLoggerConfig keeps the default of a nested option that is undefined", () => {
  const { limits, rateLimit } = defineLoggerConfig({
    clientLogs: { limits: { maxBodyBytes: undefined, maxKeys: 1 }, rateLimit: { limit: undefined, windowMs: 5 } },
  }).clientLogs;
  assert.deepEqual([limits.maxBodyBytes, limits.maxKeys], [8192, 1]);
  assert.deepEqual(rateLimit, { limit: 60, windowMs: 5 });
});
