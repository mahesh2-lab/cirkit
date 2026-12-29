import * as Sentry from "@sentry/nextjs";
import { getSentryEnvironment, getSentryRelease, redactSentryEvent } from "./lib/sentry";

const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN;

Sentry.init({
  dsn,
  enabled: Boolean(dsn),
  release: getSentryRelease(),
  environment: getSentryEnvironment(),
  beforeSend: redactSentryEvent,

  // Server-side tracing for API routes, Server Components, and Server Actions.
  tracesSampleRate: process.env.NODE_ENV === "production" ? 0.2 : 1.0,
  integrations: [
    Sentry.consoleLoggingIntegration({ levels: ["warn", "error"] }),
  ],
});
