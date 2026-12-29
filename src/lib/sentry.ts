import * as Sentry from "@sentry/nextjs";

export function getSentryRelease(): string {
  return (
    process.env.SENTRY_RELEASE ||
    process.env.NEXT_PUBLIC_SENTRY_RELEASE ||
    "cirkit@0.1.0"
  );
}

export function getSentryEnvironment(): string {
  return (
    process.env.SENTRY_ENVIRONMENT ||
    process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ||
    process.env.NODE_ENV ||
    "development"
  );
}

export interface SentryErrorContext {
  area?: string;
  route?: string;
  extra?: Record<string, string | number | boolean | undefined>;
}

/**
 * Report an unexpected exception to Sentry without attaching PII (emails, tokens, or request bodies).
 */
export function captureSentryException(
  error: unknown,
  context?: SentryErrorContext,
): void {
  const err = error instanceof Error ? error : new Error(String(error));
  Sentry.withScope((scope) => {
    if (context?.area) scope.setTag("area", context.area);
    if (context?.route) scope.setTag("route", context.route);
    if (context?.extra) {
      for (const [key, value] of Object.entries(context.extra)) {
        if (value !== undefined) scope.setExtra(key, value);
      }
    }
    Sentry.captureException(err);
  });
}

const SENSITIVE_KEY_RE =
  /^(authorization|cookie|set-cookie|password|passwd|secret|token|access_?token|refresh_?token|id_?token|api_?key|otp|verificationcode|wifipassword|wifirelayurl|relayurl)$/i;

function redactString(value: string): string {
  return value
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]")
    .replace(/(wss?:\/\/[^\s?#]+)\?[^\s#]+/gi, "$1?[REDACTED]");
}

function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || value === undefined) return value;
  if (typeof value === "string") return redactString(value);
  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY_RE.test(k) ? "[REDACTED]" : redactValue(v, depth + 1);
    }
    return out;
  }
  return value;
}

/**
 * Strip auth headers, cookies, request bodies, credentials, and relay query tokens before sending to Sentry.
 */
export function redactSentryEvent<T extends Sentry.ErrorEvent>(event: T): T {
  if (event.request) {
    delete event.request.cookies;
    delete event.request.data;
    if (event.request.headers) {
      for (const key of Object.keys(event.request.headers)) {
        if (SENSITIVE_KEY_RE.test(key)) event.request.headers[key] = "[REDACTED]";
      }
    }
  }
  if (typeof event.message === "string") {
    event.message = redactString(event.message);
  }
  if (event.exception?.values) {
    for (const ex of event.exception.values) {
      if (typeof ex.value === "string") ex.value = redactString(ex.value);
    }
  }
  if (event.extra) {
    event.extra = redactValue(event.extra) as Record<string, unknown>;
  }
  return event;
}

/**
 * Associate an opaque user ID for "users affected" and "crash-free users" metrics without PII.
 */
export function setSentryUser(userId: string | null): void {
  Sentry.setUser(userId ? { id: userId } : null);
}
