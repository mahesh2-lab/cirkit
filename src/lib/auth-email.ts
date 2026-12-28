import "server-only";
import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

export const SIGNUP_CODE_LIFETIME = 10 * 60;

export function generateSignupCode() {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

export function generateSignupChallenge() {
  return randomBytes(16).toString("hex");
}

export function isSignupChallenge(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{32}$/.test(value);
}

export function signupCodeIdentifier(email: string, challenge: string, secret: string) {
  return `signup:${createHmac("sha256", secret).update(JSON.stringify(["signup", email.trim().toLowerCase(), challenge])).digest("hex")}`;
}

export function signupCodeDigest(identifier: string, code: string, secret: string) {
  return createHmac("sha256", secret).update(JSON.stringify([identifier, code])).digest("hex");
}

export function matchesSignupCode(stored: string, identifier: string, code: string, secret: string) {
  if (!/^[a-f0-9]{64}$/.test(stored)) return false;
  return timingSafeEqual(Buffer.from(stored, "hex"), Buffer.from(signupCodeDigest(identifier, code, secret), "hex"));
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface OtpEmailTemplateInput {
  otpCode: string;
  device: string;
  location: string;
  ipAddress: string;
  time: string;
  verifyUrl: string;
  secureUrl: string;
}

export function renderOtpEmailHtml(input: OtpEmailTemplateInput) {
  const device = escapeHtml(input.device);
  const location = escapeHtml(input.location);
  const ipAddress = escapeHtml(input.ipAddress);
  const time = escapeHtml(input.time);
  const verifyUrl = escapeHtml(input.verifyUrl);
  const otpCode = escapeHtml(input.otpCode);
  const secureUrl = escapeHtml(input.secureUrl);

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>Verify your login</title>
<style>@media only screen and (max-width:620px){.wrap{width:100%!important}.pad{padding-left:22px!important;padding-right:22px!important}}</style></head>
<body style="margin:0;padding:0;background:#f7f7f7;">
<div style="display:none;max-height:0;overflow:hidden;">Confirm your Cirkit sign-in. The code expires in 10 minutes.</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#f7f7f7" style="font-family:'Segoe UI',Helvetica,Arial,sans-serif;color:#333333;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" class="wrap" width="567" bgcolor="#ffffff" style="width:567px;max-width:567px;border:1px solid #e8e8e8;border-radius:12px;">
<tr><td class="pad" style="padding:40px 32px 0;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td><img src="https://cirkit.heymahesh.in/assets/brand/icon-192.png" width="34" height="34" alt="" style="display:block;border-radius:8px;"></td><td style="padding-left:8px;font-size:18px;font-weight:700;">Cirkit</td></tr></table>
<img src="https://cirkit.heymahesh.in/showcase/circuit-live.png" width="501" alt="Cirkit circuit workspace" style="display:block;width:100%;height:auto;margin-top:28px;border:1px solid #ececec;border-radius:8px;">
<h1 style="margin:32px 0 16px;font-size:30px;line-height:38px;">Verify your login</h1>
<p style="margin:0 0 28px;font-size:15px;line-height:23px;color:#626262;">We detected a new sign-in to your account. If this was you, confirm below to continue.</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#fafafa" style="border:1px solid #ececec;border-radius:8px;"><tr><td style="padding:12px 24px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr><td style="padding:14px 0;font-size:12px;font-weight:700;color:#8a8a8a;">DEVICE</td><td align="right" style="padding:14px 0;font:14px Consolas,'Courier New',monospace;">${device}</td></tr><tr><td style="padding:14px 0;font-size:12px;font-weight:700;color:#8a8a8a;border-top:1px solid #ececec;">LOCATION</td><td align="right" style="padding:14px 0;font:14px Consolas,'Courier New',monospace;border-top:1px solid #ececec;">${location}</td></tr><tr><td style="padding:14px 0;font-size:12px;font-weight:700;color:#8a8a8a;border-top:1px solid #ececec;">IP ADDRESS</td><td align="right" style="padding:14px 0;font:14px Consolas,'Courier New',monospace;border-top:1px solid #ececec;">${ipAddress}</td></tr><tr><td style="padding:14px 0;font-size:12px;font-weight:700;color:#8a8a8a;border-top:1px solid #ececec;">TIME</td><td align="right" style="padding:14px 0;font:14px Consolas,'Courier New',monospace;border-top:1px solid #ececec;">${time}</td></tr></table></td></tr></table>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top:14px;"><tr><td align="center" bgcolor="#18181b" style="border-radius:8px;"><a href="${verifyUrl}" style="display:block;padding:14px;font-size:15px;color:#ffffff;text-decoration:none;">Verify this login</a></td></tr></table>
<div style="text-align:center;padding:30px 0;border-bottom:1px solid #ececec;">
<div style="font-size:14px;color:#8a8a8a;">or enter this code manually</div>
<div style="font-size:36px;line-height:48px;font-weight:700;letter-spacing:7px;padding:16px 0 10px;">${otpCode}</div>
<div style="font-size:14px;color:#8a8a8a;">Expires in 10 minutes</div></div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#fffbf5" style="margin:28px 0 36px;border:1px solid #f7e8d4;border-radius:8px;"><tr><td style="padding:18px 22px;font-size:14px;line-height:22px;color:#80683f;">&#9888;&#65039; If you didn’t attempt this login, your account may be compromised. <a href="${secureUrl}" style="color:#80683f;">Secure your account &rarr;</a></td></tr></table>
</td></tr>
<tr><td align="center" class="pad" style="padding:30px 32px;border-top:1px solid #e8e8e8;font-size:13px;line-height:22px;color:#8a8a8a;">You’re receiving this because of a login attempt on your account.<br><a href="https://cirkit.heymahesh.in/" style="color:#8a8a8a;">Cirkit</a> &bull; <a href="https://cirkit.heymahesh.in/about" style="color:#8a8a8a;">About</a></td></tr>
</table></td></tr></table></body></html>`;
}

export interface AccountDeletionEmailTemplateInput {
  email: string;
  requestedAt: string;
  token: string;
}

export function renderAccountDeletionEmailHtml(input: AccountDeletionEmailTemplateInput) {
  const email = escapeHtml(input.email);
  const requestedAt = escapeHtml(input.requestedAt);
  const token = escapeHtml(input.token);

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>Confirm your Cirkit account deletion</title>
<style>@media only screen and (max-width:520px){.wrap{width:100%!important}.pad{padding-left:20px!important;padding-right:20px!important}.code{font-size:32px!important;letter-spacing:6px!important}}</style></head>
<body style="margin:0;padding:0;background:#f4f4f5;">
<div style="display:none;max-height:0;overflow:hidden;">Your deletion code expires in 10 minutes.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f4f4f5" style="font-family:'Segoe UI',Helvetica,Arial,sans-serif;color:#18181b;"><tr><td align="center" style="padding:32px 12px;">
<table role="presentation" class="wrap" width="480" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:480px;max-width:480px;border:1px solid #e4e4e7;border-radius:12px;">
<tr><td class="pad" style="padding:20px 32px;border-bottom:1px solid #e4e4e7;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td><img src="https://cirkit.heymahesh.in/assets/brand/icon-192.png" width="32" height="32" alt="" style="display:block;border-radius:6px;"></td>
<td style="padding-left:10px;font-size:18px;font-weight:700;">Cirkit</td></tr></table></td></tr>
<tr><td class="pad" style="padding:36px 32px 32px;">
<h1 style="margin:0 0 12px;font-size:24px;line-height:32px;">Confirm your account deletion</h1>
<p style="margin:0 0 20px;font-size:15px;line-height:24px;color:#52525b;">We received a request to delete your Cirkit account. To proceed, enter the confirmation code below in your account settings. <strong style="color:#18181b;">Account deletion is permanent and cannot be undone.</strong></p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="font-size:13px;line-height:20px;margin:0 0 24px;border-top:1px solid #e4e4e7;border-bottom:1px solid #e4e4e7;"><tr><td style="padding:12px 0;color:#71717a;">Account</td><td align="right" style="padding:12px 0;word-break:break-all;">${email}</td></tr><tr><td style="padding:12px 0;color:#71717a;border-top:1px solid #e4e4e7;">Requested</td><td align="right" style="padding:12px 0;word-break:break-all;border-top:1px solid #e4e4e7;">${requestedAt}</td></tr><tr><td style="padding:12px 0;color:#71717a;border-top:1px solid #e4e4e7;">Code valid for</td><td align="right" style="padding:12px 0;word-break:break-all;border-top:1px solid #e4e4e7;">10 minutes</td></tr></table>
<div style="font-size:12px;color:#71717a;padding:0 0 8px;">Confirmation code</div>
<div style="background:#f4f4f5;border:1px solid #e4e4e7;border-radius:8px;padding:18px 12px;text-align:center;font:700 16px/26px Consolas,'Courier New',monospace;word-break:break-all;">${token}</div>

</td></tr>
<tr><td class="pad" style="padding:20px 32px 24px;border-top:1px solid #e4e4e7;font-size:13px;line-height:21px;color:#71717a;"><strong style="color:#18181b;">Didn’t request this?</strong><br>Do not enter or share the code. We recommend checking the security of the account you use to sign in to Cirkit.<br><br>The Cirkit team</td></tr>
</table>
<p style="margin:20px 0 0;font-size:12px;color:#71717a;"><a href="https://cirkit.heymahesh.in/" style="color:#71717a;">cirkit.heymahesh.in</a></p>
</td></tr></table></body></html>`;
}

export async function sendAuthEmail(to: string, subject: string, message: string, html?: string) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from) throw new Error("Email delivery is not configured.");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, text: message, ...(html ? { html } : {}) }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("Email delivery failed. Please try again.");
}
