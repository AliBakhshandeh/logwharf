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

// A password in a URL may hold `@`, `#`, `/` or `?`, so credentials run up to the last `@` before a space or a quote.
// The first branch passes over a plain host (`://host/`, `http://host:80/`): an `@` after it belongs to the path, such as `/@scope/pkg@1.2`.
// The last branch passes over text without an `@`, so that a long line is not scanned again from every `://`.
const URL_CREDENTIALS =
  /(?:(?:http|ws)s?:\/\/(?:[\w.-]+|\[[\da-f:.]+\]):\d+|:\/\/(?:[\w.-]+|\[[\da-f:.]+\]))[/?#]|:\/\/(?!\/)(?:((?:[^\s"\\]|\\\\)+@)|(?:[^\s"\\]|\\\\)+)/gi;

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
  // The same inside an encoded URL (`?next=%2Fcb%3Ftoken%3D…`), encoded once or more.
  const encodedUrlParam = new RegExp(`(%(?:25)*(?:3F|26|23)(?:${names}|code)(?:=|%(?:25)*3D))(?:(?!%26|%23)[^&#\\s"\\\\])+`, "gi");

  return (line) => {
    const out = line
      .replace(urlParam, `$1${CENSOR}`)
      .replace(encodedUrlParam, `$1${CENSOR}`)
      .replace(URL_CREDENTIALS, (match, credentials?: string) => (credentials ? `://${CENSOR}@` : match));
    if (!hasSensitiveKey.test(out)) return out;
    const redacted = JSON.stringify(JSON.parse(out, (key, value) => (sensitive.has(key.toLowerCase()) ? CENSOR : value)));
    return out.endsWith("\n") ? `${redacted}\n` : redacted;
  };
}
