import "./browser-build.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

const beacons: string[] = [];
Object.defineProperty(globalThis, "navigator", {
  value: { userAgent: "test", onLine: true, sendBeacon: (url: string) => beacons.push(url) > 0 },
});
console.warn = () => {};

const { getLoggerConfig, logger } = await import("../src/index.ts");
const { LogwharfProvider } = await import("../src/react.ts");

test("does nothing during server rendering", () => {
  renderToString(createElement(LogwharfProvider, { config: { service: "web" } }));
  assert.equal(getLoggerConfig().service, "app");
});

test("configures the logger before its children render", () => {
  Object.defineProperty(globalThis, "window", { value: {} });
  let seenByChild = "";
  const Child = () => {
    seenByChild = getLoggerConfig().service;
    logger.error({ msg: "from a child" });
    return null;
  };
  const html = renderToString(
    createElement(LogwharfProvider, { config: { service: "web", basePath: "/app" } }, createElement(Child), "text"),
  );
  assert.equal(seenByChild, "web");
  assert.equal(html, "text");
  assert.deepEqual(beacons, ["/app/api/client-logs"]);
});
