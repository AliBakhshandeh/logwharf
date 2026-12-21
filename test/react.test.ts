import "./browser-build.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

const beacons: string[] = [];
const bodies: Blob[] = [];
Object.defineProperty(globalThis, "navigator", {
  value: { userAgent: "test", onLine: true, sendBeacon: (url: string, body: Blob) => bodies.push(body) > 0 && beacons.push(url) > 0 },
});
console.warn = () => {};

const { getLoggerConfig, logger } = await import("../src/index.ts");
const { LogwharfProvider } = await import("../src/react.ts");

test("does nothing during server rendering", () => {
  renderToString(createElement(LogwharfProvider, { config: { service: "web" } }));
  assert.equal(getLoggerConfig().service, "app");
});

let seenByChild = "";
function Child() {
  seenByChild = getLoggerConfig().service;
  logger.error({ msg: "from a child" });
  return null;
}

test("configures the logger before its children render", () => {
  Object.defineProperty(globalThis, "window", { value: {} });
  const html = renderToString(
    createElement(LogwharfProvider, { config: { service: "web", basePath: "/app" } }, createElement(Child), "text"),
  );
  assert.equal(seenByChild, "web");
  assert.equal(html, "text");
  assert.deepEqual(beacons, ["/app/api/client-logs"]);
});

test("passes context to the logger", async () => {
  renderToString(createElement(LogwharfProvider, { config: { service: "web" }, context: () => ({ release: "1.4.2" }) }));
  logger.error({ msg: "m" });
  assert.equal(JSON.parse(await bodies.at(-1)!.text()).release, "1.4.2");
});
