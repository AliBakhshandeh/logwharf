<div align="center">

<img src=".github/assets/logo.svg" alt="" width="140">

# logwharf

**One logger for the server and the browser.**<br>
Browser errors land in your server log, secrets never leave, and everything can flow into Grafana.

<a href="https://alibakhshandeh.github.io/logwharf/"><img src="https://img.shields.io/badge/docs-alibakhshandeh.github.io%2Flogwharf-c98a4b" alt="Documentation"></a> <a href="https://github.com/AliBakhshandeh/logwharf/actions/workflows/ci.yml"><img src="https://github.com/AliBakhshandeh/logwharf/actions/workflows/ci.yml/badge.svg" alt="CI"></a> <a href="https://scorecard.dev/viewer/?uri=github.com/AliBakhshandeh/logwharf"><img src="https://api.scorecard.dev/projects/github.com/AliBakhshandeh/logwharf/badge" alt="OpenSSF Scorecard"></a> <a href="https://www.bestpractices.dev/projects/18676"><img src="https://www.bestpractices.dev/projects/18676/badge" alt="OpenSSF Best Practices"></a> <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a> <img src="https://img.shields.io/badge/node-%E2%89%A522-339933?logo=nodedotjs&logoColor=white" alt="Node 22 or newer"> <img src="https://img.shields.io/badge/types-included-3178c6?logo=typescript&logoColor=white" alt="Types included"> <img src="https://img.shields.io/badge/dependencies-1-success" alt="One dependency">

[**Documentation**](https://alibakhshandeh.github.io/logwharf/) · [Quick start](#quick-start) · [How it works](#how-it-works) · [Recipes](#recipes) · [Grafana](#send-logs-to-grafana) · [Configuration](#configuration) · [Contributing](CONTRIBUTING.md)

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
| 🪶 **Small** | One runtime dependency. Works with any framework that uses the standard `Request` and `Response`. |
| 💥 **Never breaks your app** | Circular objects, `BigInt`, a full beacon queue, an offline browser: logging never throws. |

## Quick start

```sh
npm install logwharf
```

There is no logger file to write: you configure the package once, and `import { logger } from "logwharf"` works everywhere. The examples use Next.js; [Recipes](#recipes) covers other setups.

**1. Configure the browser** in `instrumentation-client.ts`, which Next.js runs before the app becomes interactive:

```ts
// instrumentation-client.ts
import { configureLogger } from "logwharf";

configureLogger({ service: "shop", level: "warn" });
```

**2. Configure the server** once at startup. The browser config is not secret, but this one may be:

```ts
// instrumentation.ts
import { configureLogger } from "logwharf";

export function register() {
  configureLogger({ service: "shop", level: "warn" });
}
```

**3. Add the route that receives browser logs.** It picks up the server config by itself:

```ts
// app/api/client-logs/route.ts
import { createClientLogHandler } from "logwharf/server";

export const POST = createClientLogHandler();
```

**4. Log, on the server or in a component.**

```ts
import { errorToLogContext, logger } from "logwharf";

try {
  await pay();
} catch (error) {
  logger.error({ msg: "payment failed", orderId, error: errorToLogContext(error) });
}
```

Until `configureLogger` runs, the logger uses the [defaults](#configuration). A `logger.child()` keeps the config of the moment it was made, so make children inside functions, not at the top of a file.

> [!TIP]
> Keep `msg` a fixed text and put the variable parts in fields, so you can search for every line of one kind. Wrap errors with `errorToLogContext`: it keeps `code`, `status`, `errno` and the `cause` chain, and an `Error` under a key of your own would otherwise be written as `{}`.

**Before production**, limit the route to your site, and let the browser log the errors that nothing catches, with the release:

```ts
// instrumentation.ts, in register()
configureLogger({
  service: "shop",
  level: "warn",
  // Your site and its dev server: pages of other sites get 403.
  clientLogs: { allowedOrigins: ["https://shop.example.com", "http://localhost:3000"] },
});
```

```ts
// instrumentation-client.ts
configureLogger(
  { service: "shop", level: "warn", clientLogs: { captureErrors: true } },
  { context: () => ({ release: process.env.NEXT_PUBLIC_RELEASE }) },
);
```

Requires Node 22 or newer. The package is ESM; CommonJS code can `require` it from Node 22.12.

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/AliBakhshandeh/logwharf/main/.github/assets/flow-dark.svg">
  <img src="https://raw.githubusercontent.com/AliBakhshandeh/logwharf/main/.github/assets/flow-light.svg" alt="Browser logger.error() is sent with sendBeacon to your route, createClientLogHandler. It and server code logger.error() reach the logger, which redacts and writes JSON lines to stdout. Loki receives the lines directly or through a collector, and Grafana reads Loki.">
</picture>

- **Server:** one JSON line per call on stdout, plus any extra stream you add, such as Loki.
- **Browser:** the line is printed to the console and sent to your route. `error` and `fatal` use `console.warn`, so they do not open the error overlay of a dev server.
- **Edge runtimes:** the same JSON line, written with `console.log`.

Only levels at or above `level` are written, and in the browser only those are sent.

## Recipes

Tested guides for each framework, with the hook that catches its uncaught errors: [Next.js](https://alibakhshandeh.github.io/logwharf/guides/nextjs/), [React with Vite](https://alibakhshandeh.github.io/logwharf/guides/react-vite/), [React Router](https://alibakhshandeh.github.io/logwharf/guides/react-router/), [Preact](https://alibakhshandeh.github.io/logwharf/guides/preact/), [Vue](https://alibakhshandeh.github.io/logwharf/guides/vue/), [Nuxt](https://alibakhshandeh.github.io/logwharf/guides/nuxt/), [Svelte](https://alibakhshandeh.github.io/logwharf/guides/svelte/), [SvelteKit](https://alibakhshandeh.github.io/logwharf/guides/sveltekit/), [Angular](https://alibakhshandeh.github.io/logwharf/guides/angular/), [Solid](https://alibakhshandeh.github.io/logwharf/guides/solid/), [Astro](https://alibakhshandeh.github.io/logwharf/guides/astro/), [JavaScript without a framework](https://alibakhshandeh.github.io/logwharf/guides/vanilla-js/).

<details>
<summary><b>Next.js</b></summary>

Use the quick start above. If the app has a `basePath`, add it to the browser config so the browser posts to the right URL:

```ts
// instrumentation-client.ts
configureLogger({ service: "shop", basePath: "/shop" });
```

`instrumentation-client.ts` runs only in the browser and needs Next.js 15.3 or newer; on older versions, wrap the app in `LogwharfProvider` from `logwharf/react` instead. `register()` in `instrumentation.ts` runs once per server runtime (Node.js and edge) before the first request.

</details>

<details>
<summary><b>React with Vite, or any app without a server of its own</b></summary>

Configure the logger at the top of your entry file, or wrap the app in `LogwharfProvider`, and point it to a backend that receives the logs:

```ts
// src/main.tsx
import { configureLogger } from "logwharf";

configureLogger({ service: "web", clientLogs: { path: "https://api.example.com/client-logs" } });
```

A full URL is used as it is and is sent without cookies. That server must allow your site with CORS: the `POST` and `OPTIONS` methods and the `content-type` header. In development, a Vite proxy keeps it on one origin.

</details>

<details>
<summary><b>Vue</b></summary>

Configure the logger in `src/main.ts` before `mount`, and log every component error that nothing catches:

```ts
// src/main.ts
import { createApp } from "vue";
import { configureLogger, errorToLogContext, logger } from "logwharf";
import App from "./App.vue";

configureLogger({ service: "web", level: "warn", clientLogs: { path: "https://api.example.com/client-logs" } });

const app = createApp(App);
app.config.errorHandler = (error, instance, info) => {
  logger.error({ msg: "vue error", component: instance?.$options.name, info, error: errorToLogContext(error) });
};
app.mount("#app");
```

Receive the logs on your backend as in the Hono or Node.js recipes. More in [the Vue guide](https://alibakhshandeh.github.io/logwharf/guides/vue/).

</details>

<details>
<summary><b>Hono</b></summary>

```ts
import { Hono } from "hono";
import { configureLogger } from "logwharf";
import { createClientLogHandler } from "logwharf/server";

configureLogger({ service: "api", level: "warn" });
const handleClientLog = createClientLogHandler();

const app = new Hono();
app.post("/api/client-logs", (c) => handleClientLog(c.req.raw));
```

</details>

<details>
<summary><b>Plain Node.js <code>http</code></b></summary>

```ts
import { createServer } from "node:http";
import { configureLogger } from "logwharf";
import { createClientLogHandler } from "logwharf/server";

configureLogger({ service: "api", level: "warn" });
const handleClientLog = createClientLogHandler();

createServer(async (req, res) => {
  if (req.method !== "POST" || req.url !== "/api/client-logs") return void res.writeHead(404).end();

  const response = await handleClientLog(
    new Request(`http://${req.headers.host}${req.url}`, {
      method: "POST",
      // The rate limit counts per address. Behind a proxy, pass `req.headers` as they are: the proxy writes this header.
      headers: { ...req.headers, "x-forwarded-for": req.socket.remoteAddress ?? "unknown" } as Record<string, string>,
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

**Direct push.** Without a collector, give the server config a Loki stream. `instrumentation.ts` runs only on the server, so the credentials never reach the browser:

```ts
// instrumentation.ts
import { configureLogger } from "logwharf";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { createLokiStream } = await import("logwharf/loki");
  const loki = createLokiStream({
    url: process.env.LOKI_URL!,
    labels: { service: "shop", env: "production" },
    auth: { username: process.env.LOKI_USERNAME!, password: process.env.LOKI_PASSWORD! },
  });

  configureLogger({ service: "shop", level: "warn" }, { streams: [loki] });
  // Next.js exits by itself after SIGTERM, once its requests finish; this sends the last batch meanwhile.
  process.once("SIGTERM", () => void loki.flush());
}
```

Leave out `auth` for a Loki without a login. For Grafana Cloud, the username is the instance id and the password is an access policy token.

| | |
|---|---|
| Batching | every 2 seconds or every 500 lines |
| Loki down | up to 10,000 lines wait in memory and are retried with backoff; above that the oldest are dropped and `onError` is called |
| Shutdown | call `loki.flush()` when the process stops, otherwise the last lines are only on stdout |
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

## Send logs to PostHog

[PostHog Logs](https://posthog.com/docs/logs) works the same way, with another stream on the server:

```ts
import { configureLogger } from "logwharf";
import { createPostHogStream } from "logwharf/posthog";

const posthog = createPostHogStream({
  projectKey: process.env.POSTHOG_KEY!, // the project token, phc_…
  host: "https://eu.i.posthog.com", // or https://us.i.posthog.com, or your own instance
  service: "shop",
  environment: "production",
});

configureLogger({ service: "shop", level: "warn" }, { streams: [posthog] });
```

Lines with a `posthogDistinctId` or `sessionId` field are linked to that person or session replay. [The PostHog guide](https://alibakhshandeh.github.io/logwharf/guides/posthog/) shows how to add them, and the setup for Next.js.

## Send logs to Sentry, SigNoz or Axiom

These take OpenTelemetry logs, so `createOtlpStream` reaches them with a URL and a header. For Sentry Logs:

```ts
import { configureLogger } from "logwharf";
import { createOtlpStream } from "logwharf/otlp";

const sentry = createOtlpStream({
  url: process.env.SENTRY_OTLP_URL!, // https://o<org>.ingest.sentry.io/api/<project>/integration/otlp/v1/logs
  headers: { "x-sentry-auth": `sentry sentry_key=${process.env.SENTRY_PUBLIC_KEY}` },
  resource: { "service.name": "shop", "deployment.environment": "production" },
  flattenAttributes: true, // one attribute per nested field, such as http.request.method
});

configureLogger({ service: "shop", level: "warn" }, { streams: [sentry] });
```

The guides have the setup of each: [Sentry](https://alibakhshandeh.github.io/logwharf/guides/sentry/), [SigNoz](https://alibakhshandeh.github.io/logwharf/guides/signoz/), in its cloud or self-hosted, and [Axiom](https://alibakhshandeh.github.io/logwharf/guides/axiom/).

## Configuration

`configureLogger` and `LogwharfProvider` take these options; everything is optional. The package reads no environment variable.

| Option | Default | Meaning |
|---|---|---|
| `service` | `"app"` | `service` field of every server line |
| `level` | `"error"` | lowest level that is written, and sent from the browser |
| `basePath` | `""` | path prefix of the app |
| `redactKeys` | `[]` | extra keys to redact, on top of the [built-in list](https://alibakhshandeh.github.io/logwharf/security/redaction/#built-in-keys) |
| `clientLogs.path` | `"/api/client-logs"` | where the browser sends its logs: a route of your app, or a full URL |
| `clientLogs.limits` | [see the docs](https://alibakhshandeh.github.io/logwharf/configuration/client-limits/) | size limits of a browser line |
| `clientLogs.rateLimit` | 60 per minute | per client and server instance; the browser stops sending above it too |
| `clientLogs.captureErrors` | `false` | browser: log uncaught errors and unhandled promise rejections |
| `clientLogs.allowedOrigins` | `"*"` | route: the sites whose pages may send logs; set it in production |
| `clientLogs.offlineQueue` | `20` | browser: lines kept while offline and sent when it is back |
| `clientLogs.sampleRates` | `{}` | browser: share of each level that is sent, such as `{ info: 0.1 }` |
| `clientLogs.breadcrumbs` | `0` | browser: the last lines before an error, sent with it; off by default |
| `clientLogs.dedupe` | `false` | browser: send a repeated line once per rate-limit window, with `repeated`; off by default |

Functions go in the second argument of `configureLogger`, or in the props of `LogwharfProvider`: `context` returns fields for every line, such as the release, the user or the request id, on the server and in the browser; `streams` adds outputs such as [Loki](#send-logs-to-grafana) or [PostHog](#send-logs-to-posthog), and `stdout: false` writes server lines to those only.

Every option with its type and default is in **[the configuration docs](https://alibakhshandeh.github.io/logwharf/configuration/options/)**.

### Rate limit behind proxies

The rate limit uses the last `x-forwarded-for` entry, which your nearest proxy writes. Behind more than one proxy, such as a CDN in front of an ingress, that is the address of the other proxy, and all users would share one limit. Tell the handler who the client is:

```ts
createClientLogHandler({
  getClientKey: (request) => request.headers.get("cf-connecting-ip") ?? "unknown",
});
```

Without a proxy, the client writes `x-forwarded-for` itself and can avoid the limit. Overwrite the header with the address of the socket, as in the plain Node.js example above.

### What redaction does not cover

> [!WARNING]
> Redaction looks at key names and URL parameters. A secret inside free text, or inside a JSON string that you log as one value, is not found. Do not log raw bodies or headers. Log flags such as `hasAuthHeader` instead.

## API

| Import | Exports |
|---|---|
| `logwharf` | `logger`, `configureLogger`, `getLoggerConfig`, `errorToLogContext`, `getRequestLogContext`, `getClientRequestLogContext`, `getUrlLogContext`, `getHttpLogContext`, `getEventLogContext`, `getApiClientErrorLogLevel`, `detectLogDevice`, `getClientLogContext`, `createLogger`, `defineLoggerConfig`, types |
| `logwharf/react` | `LogwharfProvider` |
| `logwharf/server` | `createClientLogHandler`, `createRateLimiter` |
| `logwharf/loki` | `createLokiStream` |
| `logwharf/otlp` | `createOtlpStream`: OpenTelemetry (OTLP/HTTP) |
| `logwharf/posthog` | `createPostHogStream`: PostHog Logs |
| `logwharf/node` | `logRequests`, `requestLogMiddleware`, `requestContext`, `createStackMapper`: Node.js only |
| `logwharf/testing` | `captureLogs`: check what your code logs, in your tests |

Everything in `logwharf` is safe to import from browser code. `logwharf/react` needs React 18 or newer. Signatures and behavior of each export are in **[the API reference](https://alibakhshandeh.github.io/logwharf/reference/logwharf/)**.

### A logger of your own

The shared `logger` covers most apps. For a separate logger, such as one per tenant, create it yourself and pass it to the route handler:

```ts
import { createLogger, defineLoggerConfig } from "logwharf";
import { createClientLogHandler } from "logwharf/server";

const config = defineLoggerConfig({ service: "billing" });
const billingLogger = createLogger(config);
const handleBillingLogs = createClientLogHandler({ logger: billingLogger, config });
```

## Stay up to date

Nothing in the package checks for updates or calls home. To hear about a new version:

- **Dependabot or Renovate** opens a pull request in your repository for each new version, with its release notes. For Dependabot, add `.github/dependabot.yml`:

  ```yaml
  version: 2
  updates:
    - package-ecosystem: npm
      directory: /
      schedule:
        interval: weekly
  ```

- **Watch the releases** on GitHub: **Watch**, then **Custom**, then **Releases**. Or follow the feed: `https://github.com/AliBakhshandeh/logwharf/releases.atom`.
- **Discussions**: questions, ideas, and announcements from the maintainers, on [GitHub Discussions](https://github.com/AliBakhshandeh/logwharf/discussions).

Every version has its changes in [CHANGELOG.md](https://github.com/AliBakhshandeh/logwharf/blob/main/CHANGELOG.md). Before 1.0.0, a minor version such as 0.4.0 may change behavior: those entries are under **Changed** or **Removed**, with the code to write before and after. [The road to 1.0.0](https://alibakhshandeh.github.io/logwharf/decisions/0010-road-to-1-0-0/) says when that stops.

## Documentation

Every option, limit and default, guides for each framework, and the reasons behind the design: **[alibakhshandeh.github.io/logwharf](https://alibakhshandeh.github.io/logwharf/)**.

## Contributing

Issues and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains the setup, where things are and the rules. Report a security problem [privately](SECURITY.md), not in an issue. Everyone here follows the [code of conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE)
