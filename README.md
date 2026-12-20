<div align="center">

<img src=".github/assets/logo.svg" alt="" width="140">

# logwharf

**One [pino](https://getpino.io) logger for the server and the browser.**<br>
Browser errors land in your server log, secrets never leave, and everything can flow into Grafana.

<a href="https://github.com/AliBakhshandeh/logwharf/actions/workflows/ci.yml"><img src="https://github.com/AliBakhshandeh/logwharf/actions/workflows/ci.yml/badge.svg" alt="CI"></a> <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a> <img src="https://img.shields.io/badge/node-%E2%89%A522-339933?logo=nodedotjs&logoColor=white" alt="Node 22 or newer"> <img src="https://img.shields.io/badge/types-included-3178c6?logo=typescript&logoColor=white" alt="Types included"> <img src="https://img.shields.io/badge/dependencies-pino%20only-success" alt="Only dependency: pino">

[Quick start](#quick-start) · [How it works](#how-it-works) · [Recipes](#recipes) · [Grafana](#send-logs-to-grafana) · [Configuration](#configuration) · [Contributing](CONTRIBUTING.md)

</div>

---

```ts
logger.error({ msg: "payment failed", orderId: 42, token: "eyJhbGci..." });
```

Call this in a React component and the same line shows up in your server log, then in Grafana (shortened):

```json
{
  "level": "error",
  "service": "shop",
  "msg": "[client] payment failed",
  "orderId": 42,
  "token": "[REDACTED]",
  "source": "browser",
  "client": { "device": "mobile", "online": true }
}
```

## Why

An error in the browser is the one you never see: it happens on the user's phone, and your log only has the server side. The usual fixes are a paid error tracker or a log route you write yourself, and that route then has to stop abuse and keep tokens out of the log.

logwharf is that route, done once:

| | |
|---|---|
| 🔁 **One API everywhere** | `logger.error({ msg, ...fields })` is the same on the server, in the browser and on edge runtimes. |
| 📡 **Browser logs reach the server** | Each browser line is sent with `sendBeacon` (falling back to `fetch`), so it is not lost when the page closes. |
| 🔒 **Secrets never leave** | Tokens, cookies, passwords and API keys are replaced with `[REDACTED]` at any depth, in any letter case, in child bindings and inside URLs. This happens before a line leaves the browser or the process. |
| 🛡️ **A public route that is safe** | Body size, field count, depth and request rate are limited. A browser cannot fake `service`, `time` or `source`. |
| 📊 **Grafana Loki built in** | Lines are batched and pushed to Loki and retried while it is down, with a memory limit. A ready-made dashboard is included. |
| 🪶 **Small** | pino is the only dependency. Works with any framework that uses the standard `Request` and `Response`. |
| 💥 **Never breaks your app** | Circular objects, `BigInt`, a full beacon queue, an offline browser: logging never throws. |

## Quick start

```sh
npm install logwharf
```

**1. Create the logger once.** This file is shared with browser code, so it must not hold a secret.

```ts
// lib/logger.ts
import { createLogger, defineLoggerConfig } from "logwharf";

export const loggerConfig = defineLoggerConfig({ service: "shop", level: "warn" });
export const logger = createLogger(loggerConfig);
```

**2. Add the route that receives browser logs.** In Next.js it is one line:

```ts
// app/api/client-logs/route.ts
import { createClientLogHandler } from "logwharf/server";
import { logger, loggerConfig } from "@/lib/logger";

export const POST = createClientLogHandler(logger, loggerConfig);
```

**3. Log, on the server or in a component.**

```ts
import { errorToLogContext } from "logwharf";
import { logger } from "@/lib/logger";

try {
  await pay();
} catch (error) {
  logger.error({ msg: "payment failed", orderId, error: errorToLogContext(error) });
}
```

> [!TIP]
> Keep `msg` a fixed text and put the variable parts in fields, so you can search for every line of one kind. Wrap errors with `errorToLogContext`: it keeps `code`, `status`, `errno` and the `cause` chain, and an `Error` under a key of your own would otherwise be written as `{}`.

Requires Node 22 or newer. The package is ESM; CommonJS code can `require` it from Node 22.12.

## How it works

```mermaid
flowchart LR
    B["Browser<br/><code>logger.error()</code>"] -- "sendBeacon" --> R["Your route<br/><code>createClientLogHandler</code>"]
    S["Server code<br/><code>logger.error()</code>"] --> P
    R -- "bounded and rate limited" --> P["pino<br/>+ redaction"]
    P --> O["stdout<br/>JSON lines"]
    P -. "optional" .-> L[("Loki")]
    O -. "or a collector" .-> L
    L --> G["Grafana"]
```

- **Server:** one JSON line per call on stdout, plus any extra stream you add, such as Loki.
- **Browser:** the line is printed to the console and sent to your route. `error` and `fatal` use `console.warn`, so they do not open the error overlay of a dev server.
- **Edge runtimes:** the same JSON line, written with `console.log`.

Only levels at or above `level` are written, and in the browser only those are sent.

## Recipes

<details>
<summary><b>Next.js</b></summary>

Use the quick start above. If the app has a `basePath`, pass it to the config so the browser posts to the right URL:

```ts
defineLoggerConfig({ service: "shop", basePath: "/shop" });
```

</details>

<details>
<summary><b>React with Vite, or any app without a server of its own</b></summary>

The browser part works as it is. Point it to a backend that receives the logs:

```ts
defineLoggerConfig({ clientLogs: { path: "https://api.example.com/client-logs" } });
```

A full URL is used as it is and is sent without cookies. That server must allow your site with CORS: the `POST` and `OPTIONS` methods and the `content-type` header. In development, a Vite proxy keeps it on one origin.

</details>

<details>
<summary><b>Hono</b></summary>

```ts
import { Hono } from "hono";
import { createClientLogHandler } from "logwharf/server";
import { logger, loggerConfig } from "./lib/logger";

const handleClientLog = createClientLogHandler(logger, loggerConfig);

const app = new Hono();
app.post("/api/client-logs", (c) => handleClientLog(c.req.raw));
```

</details>

<details>
<summary><b>Plain Node.js <code>http</code></b></summary>

```ts
import { createServer } from "node:http";
import { createClientLogHandler } from "logwharf/server";
import { logger, loggerConfig } from "./lib/logger";

const handleClientLog = createClientLogHandler(logger, loggerConfig);

createServer(async (req, res) => {
  if (req.method !== "POST" || req.url !== "/api/client-logs") return void res.writeHead(404).end();

  const response = await handleClientLog(
    new Request(`http://${req.headers.host}${req.url}`, {
      method: "POST",
      headers: req.headers as Record<string, string>,
      body: req as unknown as ReadableStream,
      duplex: "half",
    } as RequestInit),
  );
  res.writeHead(response.status, { "content-type": "application/json" }).end(await response.text());
}).listen(3000);
```

</details>

<details>
<summary><b>A backend in another language</b></summary>

Accept a `POST` with a JSON body: `level`, `msg`, your fields and a `client` object. Limit its size and rate, because anyone can call it, and write it to your log as it is.

</details>

## Send logs to Grafana

Grafana reads logs from [Loki](https://grafana.com/docs/loki/latest/). Pick one way to get them there. Using both stores every line twice.

**With a collector** (recommended on Kubernetes). If something already collects stdout, such as Grafana Alloy, you are done: every server line is one JSON object, and a crash loses nothing.

**Direct push.** Without a collector, give the logger a Loki stream:

```ts
// lib/logger.ts
import { createLogger, defineLoggerConfig } from "logwharf";
import { createLokiStream } from "logwharf/loki";

export const loggerConfig = defineLoggerConfig({ service: "shop", level: "warn" });

// These variables must stay server-only: no NEXT_PUBLIC_ or VITE_ prefix.
const url = typeof window === "undefined" ? process.env.LOKI_URL : undefined;

export const loki = url
  ? createLokiStream({
      url,
      labels: { service: "shop", env: "production" },
      auth: { username: process.env.LOKI_USERNAME ?? "", password: process.env.LOKI_PASSWORD ?? "" },
    })
  : undefined;

export const logger = createLogger(loggerConfig, { streams: loki ? [loki] : [] });
```

Leave out `auth` for a Loki without a login. For Grafana Cloud, the username is the instance id and the password is an access policy token.

| | |
|---|---|
| Batching | every 2 seconds or every 500 lines |
| Loki down | up to 10,000 lines wait in memory and are retried with backoff; above that the oldest are dropped and `onError` is called |
| Shutdown | call `await loki?.flush()` in your shutdown hook, otherwise the last lines are only on stdout |
| Labels | `level` is added for you. Keep the rest few and fixed: ids and paths belong in the line |

Queries to start with:

```logql
{service="shop", level="error"} | json
{service="shop"} | json | source="browser"
sum by (level) (count_over_time({service="shop"}[5m]))
```

### Try it on your machine

Loki, Grafana and a dashboard with log volume, browser errors and all lines:

```sh
docker compose -f examples/grafana/docker-compose.yml up -d
node examples/grafana/demo.ts
```

Then open <http://localhost:3001/d/app-logs>.

## Configuration

`defineLoggerConfig` fills in the defaults. The package reads no environment variable.

| Option | Default | Meaning |
|---|---|---|
| `service` | `"app"` | `service` field of every server line |
| `level` | `"error"` | lowest level that is written, and sent from the browser |
| `basePath` | `""` | path prefix of the app |
| `redactKeys` | `[]` | extra keys to redact, on top of the [built-in list](src/redact.ts) |
| `clientLogs.path` | `"/api/client-logs"` | where the browser sends its logs: a route of your app, or a full URL |
| `clientLogs.limits` | [see `config.ts`](src/config.ts) | size limits of a browser line |
| `clientLogs.rateLimit` | 60 per minute | per client and server instance |

### Rate limit behind proxies

The rate limit uses the last `x-forwarded-for` entry, which your nearest proxy writes. Behind more than one proxy, such as a CDN in front of an ingress, that is the address of the other proxy, and all users would share one limit. Tell the handler who the client is:

```ts
createClientLogHandler(logger, loggerConfig, {
  getClientKey: (request) => request.headers.get("cf-connecting-ip") ?? "unknown",
});
```

### What redaction does not cover

> [!WARNING]
> Redaction looks at key names and URL parameters. A secret inside free text, or inside a JSON string that you log as one value, is not found. Do not log raw bodies or headers. Log flags such as `hasAuthHeader` instead.

## API

| Import | Exports |
|---|---|
| `logwharf` | `createLogger`, `defineLoggerConfig`, `errorToLogContext`, `getRequestLogContext`, `getClientRequestLogContext`, `getUrlLogContext`, `getHttpLogContext`, `getEventLogContext`, `getApiClientErrorLogLevel`, `detectLogDevice`, `getClientLogContext`, types |
| `logwharf/server` | `createClientLogHandler`, `createRateLimiter` |
| `logwharf/loki` | `createLokiStream` |

Everything in `logwharf` is safe to import from browser code.

## Contributing

Issues and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains the setup, where things are and the rules. Report a security problem [privately](SECURITY.md), not in an issue.

## License

[MIT](LICENSE)
