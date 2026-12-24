// Runs the scenario in workerd, the runtime of Cloudflare Workers. miniflare has its own lockfile here:
// `npm ci --prefix test/runtimes/workers && node test/runtimes/workers/run.mjs`.
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";

const worker = await build({
  stdin: {
    contents: `
      import { checkScenario, runScenario } from "./scenario.ts";
      export default {
        async fetch() {
          const result = await runScenario("workerd");
          checkScenario("workerd", result);
          return Response.json(result);
        },
      };`,
    resolveDir: fileURLToPath(new URL("..", import.meta.url)),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  // The conditions Wrangler uses, so pino resolves to the build a real Worker gets.
  conditions: ["workerd", "worker", "browser"],
  mainFields: ["browser", "module", "main"],
  write: false,
  logLevel: "warning",
});

const options = { modules: true, script: worker.outputFiles[0].text, compatibilityDate: "2026-12-01" };
const mf = new Miniflare(convertV4MiniflareOptions(options));
try {
  const response = await mf.dispatchFetch("http://localhost/");
  if (!response.ok) throw new Error(`workerd: ${response.status} ${await response.text()}`);
  console.error("ok: workerd");
} finally {
  await mf.dispose();
}
