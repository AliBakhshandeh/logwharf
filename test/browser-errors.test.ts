import "./browser-build.ts";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

type Line = Record<string, any>;
const beacons: Blob[] = [];
const stored = new Map<string, string>();
const page = new EventTarget();

Object.defineProperty(globalThis, "window", { value: page });
Object.defineProperty(globalThis, "navigator", {
  value: { userAgent: "Mac", onLine: true, sendBeacon: (_url: string, body: Blob) => beacons.push(body) > 0 },
});
Object.defineProperty(globalThis, "sessionStorage", {
  value: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) },
});
console.warn = () => {};

const { configureLogger } = await import("../src/index.ts");
const sent = async (): Promise<Line> => JSON.parse((await beacons.at(-1)?.text()) ?? "null");

function fire(type: string, fields: object) {
  page.dispatchEvent(Object.assign(new Event(type), fields));
}

beforeEach(() => {
  beacons.length = 0;
});

test("captures nothing by default", () => {
  configureLogger({ level: "error" });
  fire("error", { error: new Error("boom"), message: "boom" });
  assert.equal(beacons.length, 0);
});

test("logs an uncaught error with its location when captureErrors is on", async () => {
  configureLogger({ level: "error", clientLogs: { captureErrors: true } });
  fire("error", { error: new Error("boom"), message: "boom", filename: "https://shop.test/app.js", lineno: 3, colno: 9 });
  const body = await sent();
  assert.deepEqual([body.msg, body.uncaught, body.error.message], ["Uncaught error", "error", "boom"]);
  assert.match(body.error.stack, /boom/);
  assert.deepEqual(body.location, { file: "https://shop.test/app.js", line: 3, column: 9 });
});

test("logs an error event without an Error object, such as a cross-origin script error", async () => {
  fire("error", { error: null, message: "Script error." });
  const body = await sent();
  assert.equal(body.error.message, "Script error.");
  assert.equal(body.location, undefined);
});

test("logs an unhandled promise rejection", async () => {
  fire("unhandledrejection", { reason: new TypeError("no data") });
  const body = await sent();
  assert.deepEqual([body.msg, body.uncaught, body.error.name, body.error.message], ["Unhandled promise rejection", "promise", "TypeError", "no data"]);
});

test("stops when a later configureLogger turns captureErrors off", () => {
  configureLogger({ level: "error", clientLogs: { captureErrors: false } });
  fire("error", { error: new Error("boom"), message: "boom" });
  fire("unhandledrejection", { reason: new Error("no") });
  assert.equal(beacons.length, 0);
});

test("keeps the session id of the tab in sessionStorage", async () => {
  configureLogger({ level: "error" });
  const { logger } = await import("../src/index.ts");
  logger.error("m");
  const id = (await sent()).client.sessionId;
  assert.equal(typeof id, "string");
  assert.equal(stored.get("logwharf.session"), id);
});
