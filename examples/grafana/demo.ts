// Sends a few lines to Loki, one of them the way a browser does. Run: node examples/grafana/demo.ts
import { createLogger, defineLoggerConfig, errorToLogContext } from "../../src/index.ts";
import { createLokiStream } from "../../src/loki.ts";
import { createClientLogHandler } from "../../src/server/index.ts";

const config = defineLoggerConfig({ service: "demo", level: "info" });
const loki = createLokiStream({ url: process.env.LOKI_URL ?? "http://localhost:3100", labels: { service: "demo", env: "local" } });
const logger = createLogger(config, { streams: [loki] });

logger.info({ msg: "order created", orderId: 7 });
logger.error({ msg: "payment failed", error: errorToLogContext(new Error("timeout")), token: "never visible" });

const handler = createClientLogHandler(logger, config);
const body = JSON.stringify({ level: "error", msg: "button crashed", page: "/checkout" });
await handler(new Request("http://localhost/api/client-logs", { method: "POST", body }));

await loki.flush();
