// Fails when the browser bundle of `logwharf` grows past the budget: what a typical app ships for logging.
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const BUDGET_BYTES = 9 * 1024; // gzip; 8.6 KB at 0.4.0

const result = await build({
  stdin: {
    contents: 'import { configureLogger, logger } from "./src/index.ts"; configureLogger({ service: "web" }); logger.error("x");',
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  minify: true,
  platform: "browser",
  format: "esm",
  write: false,
  logLevel: "warning",
});
const [output] = result.outputFiles;
if (!output) throw new Error("esbuild wrote no file");
const size = gzipSync(output.contents).byteLength;
console.log(`browser bundle: ${size} bytes, ${(size / 1024).toFixed(1)} KB gzip, budget ${(BUDGET_BYTES / 1024).toFixed(1)} KB`);
if (size > BUDGET_BYTES) {
  console.error("Over the budget: make it smaller, or raise BUDGET_BYTES in scripts/bundle-size.ts and say why in the pull request.");
  process.exit(1);
}
