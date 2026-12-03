import crypto from "node:crypto";
import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import {
  Resend,
  type CreateEmailOptions,
  type CreateEmailRequestOptions,
  type ErrorResponse,
  type Tag,
} from "resend";

export interface SendMailResult {
  success: boolean;
  messageId?: string;
  previewUrl?: string | false;
  provider?: "resend" | "nodemailer";
  error?: string;
}

export interface SendEmailOptions {
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  from?: string;
  replyTo?: string | string[];
  tags?: Tag[];
  headers?: Record<string, string>;
  idempotencyKey?: string;
}

export interface ResendEmailClient {
  emails: Pick<Resend["emails"], "send">;
}

const DEFAULT_RESEND_FROM = "ChessCoin Security <onboarding@resend.dev>";
const DEFAULT_NODEMAILER_FROM = '"ChessCoin Security" <no-reply@chesscoin.org>';
const RESEND_REQUEST_TIMEOUT_MS = 15_000;
const MAX_RESEND_ATTEMPTS = 2;
const RESEND_RETRY_DELAY_MS = 400;

let cachedTransporter: Transporter | null = null;
let cachedResendEntry: {
  apiKey: string;
  baseUrl: string | undefined;
  client: Resend;
} | null = null;

function normalizeEnvValue(value: string | undefined): string | undefined {
  if (!value) return undefined;
  let trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed || undefined;
}

function normalizeEmailList(value: string | string[] | undefined): string[] {
  if (!value) return [];
  const items = Array.isArray(value) ? value : [value];
  return items.map((item) => item.trim()).filter(Boolean);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const getResendApiKey = (): string | undefined =>
  normalizeEnvValue(process.env.RESEND_API_KEY);

export const isResendConfigured = (): boolean => Boolean(getResendApiKey());

/**
 * Lazily creates and caches a Resend SDK client keyed by API key and base URL.
 * Lazy construction avoids throwing during ESM module evaluation before dotenv.config() runs.
 */
export const getResendClient = (apiKeyOverride?: string): Resend => {
  const apiKey = normalizeEnvValue(apiKeyOverride) ?? getResendApiKey();
  if (!apiKey) {
    throw new Error("RESEND_API_KEY is not configured.");
  }

  const baseUrl = normalizeEnvValue(process.env.RESEND_BASE_URL);
  if (
    cachedResendEntry &&
    cachedResendEntry.apiKey === apiKey &&
    cachedResendEntry.baseUrl === baseUrl
  ) {
    return cachedResendEntry.client;
  }

  const client = new Resend(apiKey, baseUrl ? { baseUrl } : undefined);
  cachedResendEntry = { apiKey, baseUrl, client };
  return client;
};

const resolveResendFromAddress = (overrideFrom?: string): string =>
  normalizeEnvValue(overrideFrom) ??
  normalizeEnvValue(process.env.RESEND_FROM) ??
  normalizeEnvValue(process.env.EMAIL_FROM) ??
  DEFAULT_RESEND_FROM;

function isTransientResendError(error: ErrorResponse): boolean {
  if (error.name === "rate_limit_exceeded" || error.statusCode === 429) {
    return true;
  }
  if (error.statusCode !== null && error.statusCode >= 500) {
    return true;
  }
  if (error.statusCode === null && error.name === "application_error") {
    return true;
  }
  return false;
}

function isTransientThrownError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === "TimeoutError" || error.name === "AbortError") {
    return true;
  }
  return /fetch failed|network|econnreset|etimedout|eai_again/i.test(error.message);
}

function formatResendError(error: ErrorResponse): string {
  const statusLabel = error.statusCode !== null ? ` (${error.statusCode})` : "";
  if (error.name === "invalid_api_key" || error.name === "missing_api_key") {
    return `Resend authentication failed${statusLabel}: ${error.message}`;
  }
  if (error.name === "rate_limit_exceeded") {
    return "Email service rate limit exceeded. Please wait a moment and try again.";
  }
  if (error.name === "daily_quota_exceeded" || error.name === "monthly_quota_exceeded") {
    return `Resend email quota exceeded${statusLabel}: ${error.message}`;
  }
  return error.message || `Resend API error${statusLabel}`;
}

export const sendEmailViaResend = async (
  options: SendEmailOptions,
  overrides?: {
    apiKey?: string;
    client?: ResendEmailClient;
    retryDelayMs?: number;
    timeoutMs?: number;
  }
): Promise<SendMailResult> => {
  const recipients = normalizeEmailList(options.to);
  if (recipients.length === 0) {
    return {
      success: false,
      provider: "resend",
      error: "Recipient email address is required.",
    };
  }

  if (!options.subject.trim()) {
    return {
      success: false,
      provider: "resend",
      error: "Email subject is required.",
    };
  }

  if (!options.html?.trim() && !options.text?.trim()) {
    return {
      success: false,
      provider: "resend",
      error: "Email body (html or text) is required.",
    };
  }

  let client: ResendEmailClient;
  try {
    client = overrides?.client ?? getResendClient(overrides?.apiKey);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to initialize Resend client.";
    console.error("[Resend] Configuration error:", message);
    return {
      success: false,
      provider: "resend",
      error: message,
    };
  }

  const from = resolveResendFromAddress(options.from);
  const replyTo = normalizeEmailList(
    options.replyTo ?? normalizeEnvValue(process.env.EMAIL_REPLY_TO)
  );

  const payload: CreateEmailOptions = {
    from,
    to: recipients,
    subject: options.subject,
    html: options.html,
    text: options.text,
    ...(replyTo.length > 0 ? { replyTo } : {}),
    ...(options.tags && options.tags.length > 0 ? { tags: options.tags } : {}),
    ...(options.headers ? { headers: options.headers } : {}),
  };

  const idempotencyKey = options.idempotencyKey?.trim() || crypto.randomUUID();
  const timeoutMs = overrides?.timeoutMs ?? RESEND_REQUEST_TIMEOUT_MS;
  const retryDelayMs = overrides?.retryDelayMs ?? RESEND_RETRY_DELAY_MS;

  for (let attempt = 1; attempt <= MAX_RESEND_ATTEMPTS; attempt++) {
    const requestOptions: CreateEmailRequestOptions = {
      idempotencyKey,
      signal: AbortSignal.timeout(timeoutMs),
    };

    try {
      const { data, error } = await client.emails.send(payload, requestOptions);

      if (!error) {
        if (!data?.id) {
          console.error("[Resend] Email send returned neither error nor message ID.");
          return {
            success: false,
            provider: "resend",
            error: "Resend did not return a message ID.",
          };
        }

        console.log("================================================================");
        console.log(`[Resend] Email sent to: ${recipients.join(", ")}`);
        console.log(`[Resend] Message ID: ${data.id}`);
        console.log("================================================================");

        return {
          success: true,
          messageId: data.id,
          previewUrl: false,
          provider: "resend",
        };
      }

      if (requestOptions.signal?.aborted) {
        const timeoutMessage = `Resend request timed out after ${timeoutMs}ms.`;
        console.error("[Resend] Request timed out:", {
          attempt,
          from,
          timeoutMs,
        });
        if (attempt < MAX_RESEND_ATTEMPTS) {
          if (retryDelayMs > 0) {
            await sleep(retryDelayMs * attempt);
          }
          continue;
        }
        return {
          success: false,
          provider: "resend",
          error: timeoutMessage,
        };
      }

      console.error("[Resend] Failed to send email:", {
        attempt,
        from,
        name: error.name,
        statusCode: error.statusCode,
        message: error.message,
      });

      if (attempt < MAX_RESEND_ATTEMPTS && isTransientResendError(error)) {
        if (retryDelayMs > 0) {
          await sleep(retryDelayMs * attempt);
        }
        continue;
      }

      return {
        success: false,
        provider: "resend",
        error: formatResendError(error),
      };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to send email via Resend.";
      console.error("[Resend] Exception while sending email:", {
        attempt,
        error: message,
      });

      if (attempt < MAX_RESEND_ATTEMPTS && isTransientThrownError(error)) {
        if (retryDelayMs > 0) {
          await sleep(retryDelayMs * attempt);
        }
        continue;
      }

      return {
        success: false,
        provider: "resend",
        error: message,
      };
    }
  }

  return {
    success: false,
    provider: "resend",
    error: "Failed to send email via Resend.",
  };
};

const getTransporter = async (): Promise<Transporter> => {
  if (cachedTransporter) {
    return cachedTransporter;
  }

  const smtpHost = normalizeEnvValue(process.env.SMTP_HOST);
  const smtpUser = normalizeEnvValue(process.env.SMTP_USER);
  const smtpPass = normalizeEnvValue(process.env.SMTP_PASS);

  // 1. If explicit SMTP credentials are provided in .env
  if (smtpHost && smtpUser) {
    const isSecure =
      process.env.SMTP_SECURE === "true" ||
      Number(process.env.SMTP_PORT) === 465;

    cachedTransporter = nodemailer.createTransport({
      host: smtpHost,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: isSecure,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });

    return cachedTransporter;
  }

  // 2. Fallback to Ethereal test account for development/testing
  try {
    const testAccount = await nodemailer.createTestAccount();
    console.log("----------------------------------------------------------------");
    console.log("[Nodemailer] Using auto-generated Ethereal test email account:");
    console.log(`[Nodemailer] User: ${testAccount.user}`);
    console.log("----------------------------------------------------------------");

    cachedTransporter = nodemailer.createTransport({
      host: testAccount.smtp.host,
      port: testAccount.smtp.port,
      secure: testAccount.smtp.secure,
      auth: {
        user: testAccount.user,
        pass: testAccount.pass,
      },
    });

    return cachedTransporter;
  } catch (err) {
    console.warn("[Nodemailer] Failed to create Ethereal test account, using JSON/Console transport:", err);
    // 3. Fallback to jsonTransport if network for ethereal fails
    cachedTransporter = nodemailer.createTransport({
      jsonTransport: true,
    });
    return cachedTransporter;
  }
};

const sendEmailViaNodemailer = async (
  options: SendEmailOptions
): Promise<SendMailResult> => {
  const recipients = normalizeEmailList(options.to);
  if (recipients.length === 0) {
    return {
      success: false,
      provider: "nodemailer",
      error: "Recipient email address is required.",
    };
  }

  try {
    const transporter = await getTransporter();
    const fromAddress =
      normalizeEnvValue(options.from) ??
      normalizeEnvValue(process.env.EMAIL_FROM) ??
      DEFAULT_NODEMAILER_FROM;

    const info = await transporter.sendMail({
      from: fromAddress,
      to: recipients.join(", "),
      subject: options.subject,
      text: options.text,
      html: options.html,
      ...(options.replyTo ? { replyTo: options.replyTo } : {}),
      ...(options.headers ? { headers: options.headers } : {}),
    });

    const previewUrl = nodemailer.getTestMessageUrl(info);

    console.log("================================================================");
    console.log(`[Nodemailer] Email sent to: ${recipients.join(", ")}`);
    console.log(`[Nodemailer] Message ID: ${info.messageId}`);
    if (previewUrl) {
      console.log(`[Nodemailer] Ethereal Preview URL: ${previewUrl}`);
    }
    console.log("================================================================");

    return {
      success: true,
      messageId: info.messageId,
      previewUrl: previewUrl || false,
      provider: "nodemailer",
    };
  } catch (error) {
    console.error("[Nodemailer] Failed to send email:", error);
    return {
      success: false,
      provider: "nodemailer",
      error: error instanceof Error ? error.message : "Failed to send email via Nodemailer",
    };
  }
};

export const buildPasswordResetEmailContent = (
  displayName: string,
  resetUrl: string
) => {
  const subject = "Reset Your ChessCoin Password";
  const textDisplayName = displayName?.trim() || "Player";
  const htmlDisplayName = escapeHtml(displayName?.trim() || "Chessmaster");
  const htmlResetUrl = escapeHtml(resetUrl);
  const currentYear = new Date().getFullYear();

  const textContent = `
Hello ${textDisplayName},

We received a request to reset your password for ChessCoin.

You can reset your password by opening the following secure link in your browser:
${resetUrl}

This link is valid for 1 hour. If you did not request a password reset, please ignore this email.

ChessCoin Security Protocol
  `.trim();

  const htmlContent = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Reset Your Password</title>
  <style>
    body {
      margin: 0;
      padding: 0;
      background-color: #080b11;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      color: #e2e8f0;
    }
    .wrapper {
      width: 100%;
      background-color: #080b11;
      padding: 40px 15px;
      box-sizing: border-box;
    }
    .container {
      max-width: 520px;
      margin: 0 auto;
      background: #0d121c;
      border: 1px solid #1e293b;
      border-radius: 20px;
      padding: 36px 30px;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.6);
    }
    .brand-header {
      text-align: center;
      margin-bottom: 28px;
    }
    .brand-title {
      font-size: 24px;
      font-weight: 700;
      color: #ffffff;
      letter-spacing: -0.5px;
      margin: 0;
    }
    .brand-title span {
      color: #38bdf8;
    }
    .badge-icon {
      width: 54px;
      height: 54px;
      margin: 0 auto 16px auto;
      background: #111a2e;
      border: 1px solid #0284c7;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      text-align: center;
      line-height: 54px;
      font-size: 24px;
    }
    h2 {
      font-size: 20px;
      font-weight: 600;
      color: #ffffff;
      margin-top: 0;
      margin-bottom: 12px;
      text-align: center;
    }
    p {
      font-size: 14px;
      line-height: 1.6;
      color: #94a3b8;
      margin-top: 0;
      margin-bottom: 18px;
    }
    .btn-container {
      text-align: center;
      margin: 30px 0;
    }
    .btn {
      display: inline-block;
      background-color: #38bdf8;
      color: #090d16 !important;
      font-weight: 700;
      font-size: 14px;
      text-decoration: none;
      padding: 13px 32px;
      border-radius: 12px;
      letter-spacing: 0.2px;
      box-shadow: 0 4px 18px rgba(56, 189, 248, 0.35);
    }
    .link-fallback {
      background: #070a12;
      border: 1px solid #1e293b;
      border-radius: 10px;
      padding: 12px 14px;
      word-break: break-all;
      font-size: 12px;
      color: #38bdf8;
      font-family: monospace;
      margin-bottom: 24px;
    }
    .footer {
      text-align: center;
      border-top: 1px solid #1e293b;
      padding-top: 22px;
      margin-top: 24px;
      font-size: 12px;
      color: #64748b;
    }
    .security-note {
      font-size: 12px;
      color: #64748b;
      margin-top: 10px;
    }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="container">
      <div class="brand-header">
        <h1 class="brand-title">Chess<span>Coin</span></h1>
      </div>

      <div class="badge-icon">🔄</div>

      <h2>Reset Your Password</h2>
      <p>Hello <strong>${htmlDisplayName}</strong>,</p>
      <p>
        We received a request to reset your password for your ChessCoin account.
        Click the button below to set a new password:
      </p>

      <div class="btn-container">
        <a href="${htmlResetUrl}" class="btn" target="_blank" rel="noopener noreferrer">
          Reset Password &rarr;
        </a>
      </div>

      <p class="security-note">
        Or copy and paste this link into your web browser:
      </p>
      <div class="link-fallback">
        <a href="${htmlResetUrl}" style="color: #38bdf8; text-decoration: none;">${htmlResetUrl}</a>
      </div>

      <p class="security-note">
        <strong>Note:</strong> This recovery link will expire in <strong>1 hour</strong>. If you did not initiate this request, no action is required and your account remains safe.
      </p>

      <div class="footer">
        &copy; ${currentYear} ChessCoin Protocol. All rights reserved.
      </div>
    </div>
  </div>
</body>
</html>
  `.trim();

  return { subject, textContent, htmlContent };
};

export const sendEmail = async (options: SendEmailOptions): Promise<SendMailResult> => {
  try {
    if (isResendConfigured()) {
      return await sendEmailViaResend(options);
    }

    return await sendEmailViaNodemailer(options);
  } catch (error) {
    console.error("[MailService] Failed to send email:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to send email",
    };
  }
};

export const sendPasswordResetEmail = async (
  to: string,
  displayName: string,
  resetUrl: string
): Promise<SendMailResult> => {
  try {
    const { subject, textContent, htmlContent } = buildPasswordResetEmailContent(
      displayName,
      resetUrl
    );

    const result = await sendEmail({
      to,
      subject,
      text: textContent,
      html: htmlContent,
      tags: [{ name: "category", value: "password_reset" }],
    });

    if (result.success && result.provider === "nodemailer") {
      console.log(`[Nodemailer] Direct Reset URL: ${resetUrl}`);
    }

    return result;
  } catch (error) {
    console.error("[MailService] Failed to send password reset email:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to send email",
    };
  }
};
