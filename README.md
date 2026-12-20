# logwharf

One [pino](https://getpino.io) logger for the server and the browser.

- `logger.error({ msg, ...fields })` works the same in both. Browser lines are also sent to your server, so they end up in the same log.
- Tokens, cookies and passwords are redacted at any depth, in child bindings and inside URLs, before a line leaves the process or the browser.
- Lines can go straight to Grafana Loki.
- Works with any framework that uses the standard `Request` and `Response`. The only dependency is pino.

## Install

```sh
npm install logwharf
```

Node 22 or newer. The package is ESM; CommonJS code can `require` it from Node 22.12.

## Setup

**1. Create the logger once.** This file is shared with browser code, so it must not contain a secret.

```ts
// lib/logger.ts
import { createLogger, defineLoggerConfig } from "logwharf";

export const loggerConfig = defineLoggerConfig({ service: "shop", level: "warn" });
export const logger = createLogger(loggerConfig);
```

**2. Add the route that receives browser logs.** For example in Next.js:

```ts
// app/api/client-logs/route.ts
import { createClientLogHandler } from "logwharf/server";
import { logger, loggerConfig } from "@/lib/logger";

export const POST = createClientLogHandler(logger, loggerConfig);
```

**3. Log.**

```ts
import { errorToLogContext } from "logwharf";
import { logger } from "@/lib/logger";

try {
  await pay();
} catch (error) {
  logger.error({ msg: "payment failed", orderId, error: errorToLogContext(error) });
}
```

Keep `msg` a fixed text and put the variable parts in fields, so lines stay searchable. Wrap errors with `errorToLogContext`: an `Error` under a key of your own is written as `{}`.

## Configuration

`defineLoggerConfig` accepts these values. The package reads no environment variable.

| Option | Default | Meaning |
|---|---|---|
| `service` | `"app"` | `service` field of every server line |
| `level` | `"error"` | lowest level that is written, and sent from the browser |
| `basePath` | `""` | path prefix of the app |
| `redactKeys` | `[]` | extra keys to redact, on top of the [built-in list](src/redact.ts) |
| `clientLogs.path` | `"/api/client-logs"` | where the browser sends its logs: a route of your app, or a full URL |
| `clientLogs.limits` | [see `config.ts`](src/config.ts) | size limits of a browser line |
| `clientLogs.rateLimit` | 60 per minute | per client and server instance |

### Choosing where browser logs go

Set `clientLogs.path` to the route that receives them:

```ts
defineLoggerConfig({ clientLogs: { path: "/internal/logs" } }); // same domain, prefixed with basePath
defineLoggerConfig({ clientLogs: { path: "https://api.example.com/logs" } }); // another server, used as it is
```

A React app without a server of its own (Vite, for example) needs a backend for this. A backend that uses the standard `Request` and `Response` can mount `createClientLogHandler`. Any other backend has to accept a `POST` with a JSON body: `level`, `msg` and your fields.

For another domain, that server must allow your site with CORS: the `POST` and `OPTIONS` methods and the `content-type` header. Cookies are not sent.

### The browser log route is public

Anyone can post to it, so the handler limits the body size, the number of fields and the request rate, and a browser cannot set `service`, `time` or `source`. Lines from it carry `source: "browser"`.

The rate limit uses the last `x-forwarded-for` entry, which your nearest proxy writes. Behind more than one proxy (a CDN in front of an ingress) that is the address of the other proxy, and all users would share one limit. Choose the right value yourself:

```ts
createClientLogHandler(logger, loggerConfig, {
  getClientKey: (request) => request.headers.get("cf-connecting-ip") ?? "unknown",
});
```

### What redaction does not cover

Redaction looks at key names and URL parameters. A secret inside free text, or inside a JSON string that you log as one value, is not found. Do not log raw bodies or headers.

## Grafana

Grafana shows logs that are stored in [Loki](https://grafana.com/docs/loki/latest/). There are two ways to get them there.

**Collector.** If your platform already collects stdout (Grafana Alloy, for example), you are done: every server line is one JSON object on stdout. This is the better choice on Kubernetes, because a crash loses nothing.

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

Leave `auth` out for a Loki without a login. Do not use both ways at once, or every line is stored twice.

- Lines still go to stdout as well.
- Lines are sent every 2 seconds or every 500 lines. Call `await loki?.flush()` in your shutdown hook, otherwise the last ones are only on stdout.
- While Loki is down, up to 10,000 lines wait in memory and are retried. Above that the oldest are dropped and `onError` is called.
- Keep `labels` few and fixed. Ids and paths belong in the line: Loki slows down with many label values.

Queries to start with:

```logql
{service="shop", level="error"} | json
{service="shop"} | json | source="browser"
sum by (level) (count_over_time({service="shop"}[5m]))
```

### Try it locally

```sh
docker compose -f examples/grafana/docker-compose.yml up -d
node examples/grafana/demo.ts
```

Then open <http://localhost:3001/d/app-logs>.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
