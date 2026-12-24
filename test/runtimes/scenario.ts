// The same checks on every runtime: Node.js, Deno, Bun (`smoke.ts`) and Cloudflare Workers (`workers/run.mjs`).
import { configureLogger, logger } from "../../src/index.ts";
import { createClientLogHandler } from "../../src/server/index.ts";

export type Line = Record<string, any>;

/** Logs on the server, then posts two browser lines to the route: one from the listed site, one from another. */
export async function runScenario(runtime: string): Promise<{ lines: Line[]; statuses: number[] }> {
  const lines: Line[] = [];
  configureLogger(
    { service: "runtimes", level: "info", clientLogs: { allowedOrigins: ["https://shop.example.com"] } },
    { streams: [{ write: (line) => void lines.push(JSON.parse(line)) }], context: () => ({ runtime }) },
  );
  logger.child({ requestId: "r1" }).warn({ token: "SECRET" }, "server line");

  const handle = createClientLogHandler();
  const post = (origin: string) =>
    handle(
      new Request("http://localhost/api/client-logs", {
        method: "POST",
        headers: { "content-type": "application/json", origin },
        body: JSON.stringify({ level: "error", msg: "browser line", password: "p" }),
      }),
    );
  const statuses = [(await post("https://shop.example.com")).status, (await post("https://evil.example.com")).status];
  return { lines, statuses };
}

/** Throws with what differs, so a failed run says why. */
export function checkScenario(runtime: string, { lines, statuses }: { lines: Line[]; statuses: number[] }) {
  const [server, browser] = lines;
  const got = {
    statuses,
    count: lines.length,
    server: [server?.level, server?.service, server?.msg, server?.token, server?.requestId, server?.runtime, typeof server?.time],
    browser: [browser?.level, browser?.msg, browser?.source, browser?.password],
  };
  const want = {
    statuses: [200, 403],
    count: 2,
    server: ["warn", "runtimes", "server line", "[REDACTED]", "r1", runtime, "number"],
    browser: ["error", "[client] browser line", "browser", "[REDACTED]"],
  };
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    throw new Error(`${runtime}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
  }
}
