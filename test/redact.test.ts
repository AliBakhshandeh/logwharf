import assert from "node:assert/strict";
import { test } from "node:test";
import { createLineRedactor } from "../src/redact.ts";

const redact = createLineRedactor(["nationalCode"]);

test("redacts keys at any depth and in any letter case, and keeps the trailing newline", () => {
  const out = redact(`${JSON.stringify({ Authorization: "Bearer a", a: { b: { c: { d: [{ token: "deep" }] } } }, otp: 123456 })}\n`);
  assert.ok(out.endsWith("}\n"));
  assert.deepEqual(JSON.parse(out), {
    Authorization: "[REDACTED]",
    a: { b: { c: { d: [{ token: "[REDACTED]" }] } } },
    otp: "[REDACTED]",
  });
});

test("redacts keys added by the app", () => {
  assert.equal(JSON.parse(redact('{"nationalcode":"001"}')).nationalcode, "[REDACTED]");
});

test("redacts secrets inside URLs, and leaves the other parameters", () => {
  const line = JSON.stringify({ full: "https://h.test/cb?code=SECRET&page=2&access_token=T#id_token=I", db: "redis://user:pass@h:1" });
  assert.deepEqual(JSON.parse(redact(line)), {
    full: "https://h.test/cb?code=[REDACTED]&page=2&access_token=[REDACTED]#id_token=[REDACTED]",
    db: "redis://[REDACTED]@h:1",
  });
});

test("does not touch an error code or a line without secrets", () => {
  const line = '{"code":"ECONNRESET","tokenSymbol":"BTC"}';
  assert.equal(redact(line), line);
});
