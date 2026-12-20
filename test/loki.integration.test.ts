// Runs only against a real Loki: LOKI_URL=http://localhost:3100 npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { createLogger, defineLoggerConfig } from "../src/index.ts";
import { createLokiStream } from "../src/loki.ts";

const url = process.env.LOKI_URL;

async function retry<T>(attempt: () => Promise<T | undefined>): Promise<T> {
  for (let i = 0; i < 60; i++) {
    const result = await attempt().catch(() => undefined);
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("timed out");
}

test("a line can be queried from Loki", { skip: !url && "LOKI_URL is not set" }, async () => {
  await retry(async () => (await fetch(`${url}/ready`)).ok || undefined);

  const errors: Error[] = [];
  const stream = createLokiStream({ url: url!, labels: { service: "logwharf-test" }, onError: (error) => errors.push(error) });
  const runId = crypto.randomUUID();
  createLogger(defineLoggerConfig({ service: "logwharf-test" }), { streams: [stream] }).error({ msg: "integration", runId });
  await stream.flush();
  assert.deepEqual(errors, []);

  const query = new URLSearchParams({ query: `{service="logwharf-test", level="error"} |= "${runId}"` });
  const values = await retry(async () => {
    const { data } = (await (await fetch(`${url}/loki/api/v1/query_range?${query}`)).json()) as {
      data: { result: { values: [string, string][] }[] };
    };
    return data.result[0]?.values;
  });
  assert.equal(JSON.parse(values[0]![1]).runId, runId);
});
