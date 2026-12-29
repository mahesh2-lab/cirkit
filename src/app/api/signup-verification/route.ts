import { auth } from "../../../utils/auth";
import { rateLimit, rateLimitSignup, rateLimitResponse, trustedRequestOrigin } from "../../../lib/apiSecurity";
import { generateSignupChallenge, generateSignupCode, isSignupChallenge, renderOtpEmailHtml, sendAuthEmail, signupCodeDigest, signupCodeIdentifier, SIGNUP_CODE_LIFETIME } from "../../../lib/auth-email";
import { signupLegalRecord } from "../../../lib/legal";
import { withApiFailure } from "../../../lib/apiFailure";
import { readJsonRequestBody } from "../../../utils/requestBody";

async function sendVerification(request: Request) {
  if (!trustedRequestOrigin(request.headers.get("origin"), new URL(request.url).origin, process.env.BETTER_AUTH_URL, process.env.NODE_ENV === "production")) {
    return Response.json({ error: "Request origin is not allowed." }, { status: 403 });
  }
  const forwardedFor = request.headers.get("x-forwarded-for");
  const ipAddress = forwardedFor?.split(",")[0]?.trim() || request.headers.get("x-real-ip")?.trim() || "Unknown";
  // Only apply per-IP limiting when a proxy supplied a real client IP;
  // avoid collapsing headerless requests into one shared "Unknown" bucket.
  if (ipAddress !== "Unknown") {
    const ipRetry = rateLimit("signup-email-ip", ipAddress, 10, 15 * 60_000);
    if (ipRetry) return rateLimitResponse(ipRetry);
  }
  const parsed = await readJsonRequestBody(request, 4096);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: parsed.status });
  const body = parsed.value as Record<string, unknown> | null;
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!body || !signupLegalRecord(body) || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return Response.json({ error: "Enter a valid email and accept the current Terms of Service." }, { status: 400 });
  }
  const retry = rateLimitSignup("email", email);
  if (retry) return rateLimitResponse(retry);
  const code = generateSignupCode();
  const challenge = generateSignupChallenge();
  const { internalAdapter, secret } = await auth.$context;
  const identifier = signupCodeIdentifier(email, challenge, secret);
  try {
    await internalAdapter.createVerificationValue({ identifier, value: signupCodeDigest(identifier, code, secret), expiresAt: new Date(Date.now() + SIGNUP_CODE_LIFETIME * 1000) });
    // The adapter's lookup also runs its throttled expired-verification cleanup.
    if (!await internalAdapter.findVerificationValue(identifier)) throw new Error("Could not store verification code.");
    const appOrigin = (process.env.BETTER_AUTH_URL || new URL(request.url).origin).replace(/\/$/, "");
    const rawUserAgent = request.headers.get("user-agent") || "Unknown device";
    const device = rawUserAgent.length > 64 ? `${rawUserAgent.slice(0, 61)}...` : rawUserAgent;
    const city = request.headers.get("x-vercel-ip-city") || request.headers.get("cf-ipcity");
    const country = request.headers.get("x-vercel-ip-country") || request.headers.get("cf-ipcountry");
    const location = [city, country].filter(Boolean).join(", ") || "Unknown";
    const time = `${new Date().toISOString().replace("T", " ").slice(0, 16)} UTC`;
    const html = renderOtpEmailHtml({
      otpCode: code,
      device,
      location,
      ipAddress,
      time,
      verifyUrl: `${appOrigin}/signup`,
      secureUrl: `${appOrigin}/login`,
    });
    await sendAuthEmail(
      email,
      "Your Cirkit verification code",
      `Your Cirkit verification code is: ${code}\n\nEnter this 6-digit code on the signup page to create your account. It expires in 10 minutes. If you did not request it, ignore this email.`,
      html
    );
    if (isSignupChallenge(body.previousChallenge)) {
      const previous = signupCodeIdentifier(email, body.previousChallenge, secret);
      await internalAdapter.consumeVerificationValue(previous);
    }
    return Response.json({ success: true, challenge }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    await internalAdapter.deleteVerificationByIdentifier(identifier).catch(() => undefined);
    return Response.json({ error: "Could not send your verification email. Please try again later." }, { status: 503 });
  }
}

export const POST = withApiFailure(sendVerification, "Could not send your verification email. Please try again later.");
