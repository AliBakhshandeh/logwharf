// Runs the browser code in a real Chromium against a real route. `npm run test:browser`; needs `npx playwright install chromium`.
import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { type Browser, chromium, type Page } from "playwright";
import { createLogger, defineLoggerConfig, type LoggerConfigInput } from "../../src/index.ts";
import { createClientLogHandler } from "../../src/server/index.ts";

type Line = Record<string, any>;
const lines: Line[] = [];
const statuses: number[] = [];
let handle: (request: Request) => Promise<Response>;

function useRoute(clientLogs: LoggerConfigInput["clientLogs"] = {}) {
  const config = defineLoggerConfig({ service: "e2e", level: "trace", clientLogs });
  const logger = createLogger(config, { streams: [{ write: (line) => void lines.push(JSON.parse(line)) }] });
  handle = createClientLogHandler({ logger, config });
}

const bundle = await build({
  stdin: {
    contents: 'import { configureLogger, logger } from "../../src/index.ts"; window.lw = { configureLogger, logger };',
    resolveDir: fileURLToPath(new URL(".", import.meta.url)),
    loader: "ts",
  },
  bundle: true,
  platform: "browser",
  format: "esm",
  write: false,
  logLevel: "warning",
});
const script = bundle.outputFiles[0]!.text;

const toRequest = (req: IncomingMessage) =>
  new Request(`http://${req.headers.host}${req.url}`, {
    method: "POST",
    headers: req.headers as Record<string, string>,
    body: req as unknown as ReadableStream,
    duplex: "half",
  } as RequestInit);

const server = createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/api/client-logs") {
    const response = await handle(toRequest(req));
    statuses.push(response.status);
    res.writeHead(response.status, { "content-type": "application/json" }).end(await response.text());
  } else if (req.url === "/app.js") {
    res.writeHead(200, { "content-type": "text/javascript" }).end(script);
  } else {
    res.writeHead(200, { "content-type": "text/html" }).end('<!doctype html><script type="module" src="/app.js"></script>');
  }
});

let browser: Browser;
let origin: string;

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server.close();
});

beforeEach(() => {
  lines.length = statuses.length = 0;
  useRoute();
});

async function openPage(config: LoggerConfigInput, context?: object): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto(origin);
  await page.waitForFunction(() => "lw" in window);
  await page.evaluate(
    ([input, fields]) => {
      const { configureLogger } = (window as any).lw;
      configureLogger(input, fields ? { context: () => fields } : {});
    },
    [config, context] as const,
  );
  return page;
}

async function until(check: () => boolean, what: string) {
  const end = Date.now() + 5_000;
  while (!check()) {
    if (Date.now() > end) assert.fail(`timed out waiting for ${what}; lines: ${JSON.stringify(lines)}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

const log = (page: Page, level: string, msg: string, fields: object = {}) =>
  page.evaluate(([l, m, f]) => (window as any).lw.logger[l](f, m), [level, msg, fields] as const);

test("captures uncaught errors and unhandled rejections when captureErrors is on", async () => {
  const page = await openPage({ level: "error", clientLogs: { captureErrors: true } });
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error("boom");
    });
    setTimeout(() => Promise.reject(new TypeError("no data")), 5);
  });
  await until(() => lines.length === 2, "two captured lines");
  assert.deepEqual(
    lines.map((line) => [line.msg, line.uncaught, line.error.message, line.source]),
    [
      ["[client] Uncaught error", "error", "boom", "browser"],
      ["[client] Unhandled promise rejection", "promise", "no data", "browser"],
    ],
  );
  await page.context().close();
});

test("keeps one session id per tab, across a reload", async () => {
  const page = await openPage({ level: "error" });
  await log(page, "error", "first");
  await page.reload();
  await page.waitForFunction(() => "lw" in window);
  await log(page, "error", "after reload");
  const other = await page.context().newPage();
  await other.goto(origin);
  await other.waitForFunction(() => "lw" in window);
  await log(other, "error", "other tab");
  await until(() => lines.length === 3, "three lines");
  const ids = lines.map((line) => line.client.sessionId);
  assert.equal(ids[0], ids[1]);
  assert.notEqual(ids[0], ids[2]);
  await page.context().close();
});

test("sends at most the rate limit, then reports what it held back", async () => {
  const page = await openPage({ level: "error", clientLogs: { rateLimit: { limit: 3, windowMs: 1_000 } } });
  await page.evaluate(() => {
    for (let n = 1; n <= 6; n++) (window as any).lw.logger.error({ n }, "burst");
  });
  await until(() => lines.length === 3, "three sent lines");
  await new Promise((resolve) => setTimeout(resolve, 1_100));
  await log(page, "error", "after the window");
  await until(() => lines.length === 4, "the line after the window");
  assert.equal(lines[3]?.dropped, 3);
  await page.context().close();
});

test("keeps lines while offline and sends them when the browser is back online", async () => {
  const page = await openPage({ level: "error" });
  await page.context().setOffline(true);
  await log(page, "error", "while offline");
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(lines.length, 0);
  await page.context().setOffline(false);
  await until(() => lines.length === 1, "the held line");
  assert.equal(lines[0]?.msg, "[client] while offline");
  assert.equal(typeof lines[0]?.delayedMs, "number");
  await page.context().close();
});

test("the route refuses a page from a site that allowedOrigins does not list", async () => {
  useRoute({ allowedOrigins: ["https://shop.example.com"] });
  const page = await openPage({ level: "error" });
  await log(page, "error", "from the wrong site");
  await until(() => statuses.length === 1, "the route's answer");
  assert.deepEqual([statuses[0], lines.length], [403, 0]);

  useRoute({ allowedOrigins: [origin] });
  await log(page, "error", "from the right site");
  await until(() => lines.length === 1, "the allowed line");
  await page.context().close();
});

test("adds context fields, samples by level, and prints the level name", async () => {
  const page = await openPage({ level: "info", clientLogs: { sampleRates: { info: 0 } } }, { release: "1.4.2" });
  const printed: unknown[] = [];
  page.on("console", async (message) => printed.push(await message.args()[1]?.jsonValue()));
  await log(page, "info", "sampled out");
  await log(page, "error", "kept");
  await until(() => lines.length === 1 && printed.length === 2, "one sent line and two printed");
  assert.deepEqual([lines[0]?.msg, lines[0]?.release], ["[client] kept", "1.4.2"]);
  assert.deepEqual(
    printed.map((line: any) => line.level),
    ["info", "error"],
  );
  await page.context().close();
});

test("with breadcrumbs, the route logs the lines that came before an error", async () => {
  const page = await openPage({ level: "error", clientLogs: { breadcrumbs: 5 } });
  await log(page, "debug", "opened cart");
  await log(page, "info", "added item");
  await log(page, "error", "pay failed");
  await until(() => lines.length === 1, "the error line");
  assert.deepEqual(
    lines[0]?.breadcrumbs.map((line: Line) => [line.level, line.msg]),
    [["debug", "opened cart"], ["info", "added item"]],
  );
  await page.context().close();
});
