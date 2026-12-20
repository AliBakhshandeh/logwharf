const CENSOR = "[REDACTED]";

/** Keys whose value never reaches the output, at any depth and in any letter case. */
const SENSITIVE_KEYS = [
  "cookie",
  "set-cookie",
  "authorization",
  "proxy-authorization",
  "x-access-token",
  "x-api-key",
  "x-userinfo",
  "token",
  "accessToken",
  "access_token",
  "refreshToken",
  "refresh_token",
  "idToken",
  "id_token",
  "password",
  "otp",
  "secret",
  "clientSecret",
  "client_secret",
  "apiKey",
  "api_key",
];

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Returns a function that redacts one finished JSON line. Working on the line, not on the log
 * arguments, covers child bindings, every depth and tokens inside URLs with a single rule.
 */
export function createLineRedactor(extraKeys: readonly string[] = []): (line: string) => string {
  const keys = [...SENSITIVE_KEYS, ...extraKeys].map((key) => key.toLowerCase());
  const sensitive = new Set(keys);
  const names = keys.map(escapeRegExp).join("|");
  const hasSensitiveKey = new RegExp(`"(?:${names})":`, "i");
  // `code` is the OAuth authorization code. As a JSON key it is usually an error code, so it counts only in URLs.
  const urlParam = new RegExp(`([?&#](?:${names}|code)=)[^&#\\s"\\\\]+`, "gi");
  const urlCredentials = /(:\/\/)[^/\s"@?#]+@/g;

  return (line) => {
    const out = line.replace(urlParam, `$1${CENSOR}`).replace(urlCredentials, `$1${CENSOR}@`);
    if (!hasSensitiveKey.test(out)) return out;
    const redacted = JSON.stringify(JSON.parse(out, (key, value) => (sensitive.has(key.toLowerCase()) ? CENSOR : value)));
    return out.endsWith("\n") ? `${redacted}\n` : redacted;
  };
}
