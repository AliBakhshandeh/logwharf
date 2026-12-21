// `node test/runtimes/smoke.ts`, `deno run -A test/runtimes/smoke.ts` or `bun test/runtimes/smoke.ts`.
import { checkScenario, runScenario } from "./scenario.ts";

const globals = globalThis as Record<string, unknown>;
const runtime = "Deno" in globals ? "deno" : "Bun" in globals ? "bun" : "node";
checkScenario(runtime, await runScenario(runtime));
console.error(`ok: ${runtime}`);
