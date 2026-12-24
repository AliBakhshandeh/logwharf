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

test("redacts a password with special characters in a URL", () => {
  const redacted = {
    "postgres://user:p@ss@h/db": "postgres://[REDACTED]@h/db",
    "postgres://user:p#ss@h/db": "postgres://[REDACTED]@h/db",
    "postgres://user:p/ss@h/db": "postgres://[REDACTED]@h/db",
    "postgres://user:p?ss@h/db": "postgres://[REDACTED]@h/db",
    "postgres://user:p\\ss@h/db": "postgres://[REDACTED]@h/db",
    "postgres://user:12/ss@h/db": "postgres://[REDACTED]@h/db",
    "https://user:p/ss@h/a": "https://[REDACTED]@h/a",
    "https://ghp_token@h/a": "https://[REDACTED]@h/a",
    "https://a.test/x,redis://:p/ss@h": "https://a.test/x,redis://[REDACTED]@h",
  };
  for (const [url, expected] of Object.entries(redacted)) {
    const out = redact(JSON.stringify({ url }));
    assert.equal(JSON.parse(out).url, expected);
    assert.equal(redact(out), out, "the route redacts the line again");
  }
});

test("keeps an @ in the path of a URL, as in a stack", () => {
  const stack = [
    "Error: m",
    "at f (http://localhost:5173/@vite/client:1:2)",
    "at g (https://cdn.test/npm/@scope/pkg@1.2.3/index.js:1:2)",
    "at h (file:///app/node_modules/.pnpm/pkg@1.0.0/index.js:1:2)",
    "at i (webpack://_N_E/./node_modules/pkg@1.0.0/index.js:1:2)",
    "render@https://shop.test/app.js:1:2",
    "http://[::1]:3000/@id/x",
  ].join("\n");
  const line = JSON.stringify({ stack });
  assert.equal(redact(line), line);
});

test("redacts secrets inside an encoded URL, and leaves its other parameters", () => {
  const redacted = {
    "https://h.test/login?next=%2Fcb%3Ftoken%3DSECRET": "https://h.test/login?next=%2Fcb%3Ftoken%3D[REDACTED]",
    "https://h.test/login?next=%2Fcb%3Fa%3D1%26code%3DSECRET%26page%3D2&x=1": "https://h.test/login?next=%2Fcb%3Fa%3D1%26code%3D[REDACTED]%26page%3D2&x=1",
    "https://h.test/login?next=%252Fcb%253Ftoken%253DSECRET": "https://h.test/login?next=%252Fcb%253Ftoken%253D[REDACTED]",
    "https://h.test/login?next=%2Fcb%3FtokenSymbol%3DBTC": "https://h.test/login?next=%2Fcb%3FtokenSymbol%3DBTC",
    "https://h.test/cb?token=a%26b&page=2": "https://h.test/cb?token=[REDACTED]&page=2",
  };
  for (const [url, expected] of Object.entries(redacted)) assert.equal(JSON.parse(redact(JSON.stringify({ url }))).url, expected);
});
