import { createOtlpStream, type OtlpOptions, type OtlpStream } from "./otlp.ts";

export interface PostHogOptions extends Pick<OtlpOptions, "batchSize" | "intervalMs" | "maxQueue" | "timeoutMs" | "onError"> {
  /** The project token, `phc_…`. Not a personal API key (`phx_…`). */
  projectKey: string;
  /** Where PostHog takes events: `https://us.i.posthog.com`, `https://eu.i.posthog.com` or your own instance. */
  host: string;
  /** `service.name` in PostHog Logs. */
  service: string;
  /** `deployment.environment` in PostHog Logs. */
  environment?: string;
}

export type PostHogStream = OtlpStream;

/**
 * Batches log lines and sends them to PostHog Logs. A line with `posthogDistinctId` is linked to that person, and one
 * with `sessionId` to that session replay.
 */
export function createPostHogStream({
  projectKey,
  host,
  service,
  environment,
  onError = (error) => console.error("[posthog]", error.message),
  ...batching
}: PostHogOptions): PostHogStream {
  return createOtlpStream({
    ...batching,
    url: `${host.replace(/\/$/, "")}/i/v1/logs`,
    headers: { Authorization: `Bearer ${projectKey}` },
    resource: { "service.name": service, ...(environment ? { "deployment.environment": environment } : {}) },
    flattenAttributes: true,
    onError,
  });
}
