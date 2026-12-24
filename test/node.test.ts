import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { build } from "esbuild";
import { configureLogger, logger } from "../src/index.ts";
import { createStackMapper, logRequests, requestContext, requestLogMiddleware } from "../src/node/index.ts";
import { createClientLogHandler } from "../src/server/index.ts";
import { captureLogs } from "../src/testing.ts";

type Call = [level: string, fields: Record<string, any>, msg?: string];
function fakeLogger() {
  const calls: Call[] = [];
  const at = (level: string) => (fields: Record<string, any>, msg?: string) => void calls.push([level, fields, msg]);
  return { calls, logger: { trace: at("trace"), debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error"), fatal: at("fatal") } };
}

test("logRequests writes one line per request, keeps a plain incoming id and sets it on the response", async () => {
  const { calls, logger } = fakeLogger();
  const handle = logRequests(async () => new Response("ok", { status: 404 }), { logger });
  const response = await handle(new Request("http://localhost/cart?token=t", { headers: { "x-request-id": "abc-1" } }));
  assert.equal(response.headers.get("x-request-id"), "abc-1");
  const [level, fields, msg] = calls[0] ?? [];
  assert.deepEqual([level, msg, fields?.requestId, fields?.method, fields?.path, fields?.status], ["warn", "request", "abc-1", "GET", "/cart", 404]);
  assert.equal(typeof fields?.durationMs, "number");
});

test("logRequests makes a new id for a missing or unsafe one, and logs a thrown handler as 500", async () => {
  const { calls, logger } = fakeLogger();
  const handle = logRequests(
    async () => {
      throw new Error("db down");
    },
    { logger },
  );
  const request = new Request("http://localhost/pay", { method: "POST", headers: { "x-request-id": "a b;forged" } });
  await assert.rejects(handle(request), /db down/);
  const [level, fields] = calls[0] ?? [];
  assert.deepEqual([level, fields?.status, fields?.error.message], ["error", 500, "db down"]);
  assert.match(fields?.requestId, /^[0-9a-f-]{36}$/);
});

test("requestContext of one copy of the package sees a request of another, as in a Next.js build", async () => {
  const copy = "../src/node/requests.ts?copy"; // Node.js loads it as a module of its own
  const other = (await import(copy)) as typeof import("../src/node/requests.ts");
  assert.notEqual(other.requestContext, requestContext);
  const { logger } = fakeLogger();
  const handle = logRequests(async () => Response.json(other.requestContext()), { logger });
  const response = await handle(new Request("http://localhost/", { headers: { "x-request-id": "r-8" } }));
  assert.deepEqual(await response.json(), { requestId: "r-8" });
});

test("requestContext gives every line of the request its id, through the shared logger", async () => {
  configureLogger({ level: "info" }, { context: requestContext });
  const logs = captureLogs();
  const handle = logRequests(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1));
    logger.info({ note: "only here" }, "inside");
    return new Response("ok");
  });
  await handle(new Request("http://localhost/", { headers: { "x-request-id": "r-7" } }));
  logger.info("outside");
  logs.restore();
  assert.deepEqual(
    logs.lines.map((line) => [line.msg, line.requestId]),
    [["inside", "r-7"], ["request", "r-7"], ["outside", undefined]],
  );
  assert.equal(logs.lines[1]?.note, undefined, "fields of one line must not leak into the next");
});

async function serve(t: TestContext, middleware: ReturnType<typeof requestLogMiddleware>) {
  const server = createServer((request, response) =>
    middleware(request, response, () => {
      response.writeHead(request.url?.startsWith("/fail") ? 503 : 200).end(String(requestContext()?.requestId));
    }),
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

test("requestLogMiddleware logs Node.js requests and runs the rest of the chain with the id", async (t) => {
  const { calls, logger } = fakeLogger();
  const url = await serve(t, requestLogMiddleware({ logger }));
  const response = await fetch(`${url}/fail?secret=1`, { headers: { "x-request-id": "n-1" } });
  assert.deepEqual([response.headers.get("x-request-id"), await response.text()], ["n-1", "n-1"]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const [level, fields] = calls[0] ?? [];
  assert.deepEqual([level, fields?.path, fields?.status, fields?.aborted], ["error", "/fail", 503, undefined]);
});

/** A minified build of a small source file, with its map, served from `/assets`. */
async function builtApp() {
  const root = mkdtempSync(join(tmpdir(), "logwharf-maps-"));
  mkdirSync(join(root, "src"));
  mkdirSync(join(root, "dist", "assets"), { recursive: true });
  writeFileSync(join(root, "src", "app.ts"), 'export function pay(amount: number) {\n  if (amount > 0) return amount;\n  throw new Error("refused amount");\n}\n');
  await build({ entryPoints: [join(root, "src", "app.ts")], outfile: join(root, "dist", "assets", "app.js"), minify: true, sourcemap: true, format: "esm", logLevel: "warning" });
  const code = readFileSync(join(root, "dist", "assets", "app.js"), "utf8");
  const column = code.indexOf("throw") + 1;
  return { dist: join(root, "dist"), stack: `Error: refused amount\n    at pay (https://shop.example.com/assets/app.js:1:${column})\n    at https://cdn.example.com/other.js:1:5` };
}

test("createStackMapper puts source positions in place of minified ones, and leaves frames without a map", async () => {
  const { dist, stack } = await builtApp();
  const mapped = createStackMapper({ dir: dist })(stack);
  assert.match(mapped, /at pay \(.*src\/app\.ts:3:3\)/);
  assert.match(mapped, /at https:\/\/cdn\.example\.com\/other\.js:1:5$/);
  assert.equal(createStackMapper({ dir: dist, urlPrefix: "/static" })(stack.replace("/assets/", "/static/assets/")), mapped);
});

test("createStackMapper never reads outside its folder", async () => {
  const { dist } = await builtApp();
  const frame = "    at x (/../../../etc/passwd.js:1:1)";
  assert.equal(createStackMapper({ dir: dist })(frame), frame);
});

test("createStackMapper maps paths with [id] and (group) folders, and an encoded path cannot leave its folder", () => {
  const root = mkdtempSync(join(tmpdir(), "logwharf-maps-"));
  const dir = join(root, "build");
  const sourceMap = JSON.stringify({ version: 3, sources: ["src/page.ts"], names: [], mappings: "AAAA" });
  for (const folder of ["[id]", "(shop)", "(.)photo"]) {
    mkdirSync(join(dir, folder), { recursive: true });
    writeFileSync(join(dir, folder, "page.js.map"), sourceMap);
  }
  writeFileSync(join(root, "outside.js.map"), sourceMap);
  const mapStack = createStackMapper({ dir });
  for (const folder of ["%5Bid%5D", "(shop)", "(.)photo"]) {
    assert.equal(mapStack(`at f (https://shop.test/${folder}/page.js:1:1)`), "at f (src/page.ts:1:1)");
  }
  for (const path of ["%2e%2e%2foutside", "%E0%A4%A"]) {
    const frame = `at f (https://shop.test/${path}.js:1:1)`;
    assert.equal(mapStack(frame), frame);
  }
});

test("createStackMapper follows the map file that a script names, as in a Turbopack build, but not out of its folder", () => {
  const root = mkdtempSync(join(tmpdir(), "logwharf-maps-"));
  const dir = join(root, "build");
  mkdirSync(join(dir, "chunks"), { recursive: true });
  const sourceMap = { version: 3, sources: ["src/page.ts"], names: [], mappings: "AAAA" };
  // Turbopack writes the map in sections.
  writeFileSync(join(dir, "chunks", "0a-b.js.map"), JSON.stringify({ version: 3, sources: [], sections: [{ offset: { line: 0, column: 0 }, map: sourceMap }] }));
  writeFileSync(join(root, "outside.js.map"), JSON.stringify(sourceMap));
  writeFileSync(join(dir, "chunks", "page.js"), "f()\n\n//# sourceMappingURL=0a-b.js.map\n");
  writeFileSync(join(dir, "chunks", "escape.js"), "f()\n//# sourceMappingURL=../../outside.js.map");
  const mapStack = createStackMapper({ dir });
  assert.equal(mapStack("at f (https://shop.test/chunks/page.js:1:1)"), "at f (src/page.ts:1:1)");
  const frame = "at f (https://shop.test/chunks/escape.js:1:1)";
  assert.equal(mapStack(frame), frame);
});

test("the route applies mapStack to the stacks of a line, and keeps them when it throws", async () => {
  const lines: Record<string, any>[] = [];
  const config = (await import("../src/index.ts")).defineLoggerConfig({ level: "trace" });
  const shared = (await import("../src/index.ts")).createLogger(config, { streams: [{ write: (line) => void lines.push(JSON.parse(line)) }] });
  const post = (mapStack: (stack: string) => string) =>
    createClientLogHandler({ logger: shared, config, mapStack })(
      new Request("http://localhost/api/client-logs", {
        method: "POST",
        body: JSON.stringify({ level: "error", msg: "m", error: { stack: "min:1", cause: { stack: "min:2" } } }),
      }),
    );
  await post((stack) => stack.replace("min", "src"));
  await post(() => {
    throw new Error("bad map");
  });
  assert.deepEqual(
    lines.map((line) => [line.error.stack, line.error.cause.stack]),
    [["src:1", "src:2"], ["min:1", "min:2"]],
  );
});

test("logRequests logs the errors of Next.js redirect() and notFound() with their status, and throws them again", async () => {
  const { calls, logger } = fakeLogger();
  const digests = ["NEXT_REDIRECT;replace;/login?next=a;b;307;", "NEXT_HTTP_ERROR_FALLBACK;404", "NEXT_NOT_FOUND", "1234567"];
  for (const digest of digests) {
    const thrownError = Object.assign(new Error("thrown"), { digest });
    const handle = logRequests(
      async () => {
        throw thrownError;
      },
      { logger },
    );
    await assert.rejects(handle(new Request("http://localhost/account")), thrownError);
  }
  assert.deepEqual(
    calls.map(([level, fields]) => [level, fields.status, "error" in fields]),
    [["info", 307, false], ["warn", 404, false], ["warn", 404, false], ["error", 500, true]],
  );
});
