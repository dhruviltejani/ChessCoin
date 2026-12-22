import type { Transporter } from "nodemailer";
import MailjetImport, {
  type LibraryResponse,
  type SendEmailV3_1,
} from "node-mailjet";

type NodemailerModule = typeof import("nodemailer");
let nodemailerModulePromise: Promise<NodemailerModule> | null = null;

async function getNodemailerModule(): Promise<NodemailerModule> {
  if (!nodemailerModulePromise) {
    nodemailerModulePromise = import("nodemailer");
  }
  const mod = await nodemailerModulePromise;
  return (mod as unknown as { default?: NodemailerModule }).default ?? mod;
}

export type MailjetConstructor = typeof MailjetImport.default;
export type MailjetClientInstance = InstanceType<MailjetConstructor>;

const MailjetCtor =
  (MailjetImport as unknown as { default?: MailjetConstructor }).default ??
  (MailjetImport as unknown as MailjetConstructor);

export type MailjetRequestData = string | Record<string, unknown>;

export interface SendMailResult {
  success: boolean;
  messageId?: string;
  previewUrl?: string | false;
  provider?: "mailjet" | "nodemailer";
  error?: string;
}

export interface EmailTag {
  name: string;
  value: string;
}

export interface SendEmailOptions {
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  from?: string;
  replyTo?: string | string[];
  tags?: EmailTag[];
  headers?: Record<string, string>;
  customId?: string;
  idempotencyKey?: string;
}

export interface MailjetRequestResult<Body = SendEmailV3_1.Response> {
  body: Body;
  response?: LibraryResponse<Body>["response"];
}

export interface MailjetEmailClient {
  post(
    resource: string,
    config?: { version?: `v${number}` | `v${number}.${number}` }
  ): {
    request<Body extends MailjetRequestData = SendEmailV3_1.Response>(
      data?: MailjetRequestData
    ): Promise<MailjetRequestResult<Body>>;
  };
}

const DEFAULT_MAILJET_FROM = "ChessCoin Security <no-reply@chesscoin.org>";
const DEFAULT_NODEMAILER_FROM = '"ChessCoin Security" <no-reply@chesscoin.org>';
const MAILJET_REQUEST_TIMEOUT_MS = 15_000;
const MAX_MAILJET_ATTEMPTS = 2;
const MAILJET_RETRY_DELAY_MS = 400;
const MAILJET_CUSTOM_ID_MAX_LEN = 64;
const MAILJET_CUSTOM_CAMPAIGN_MAX_LEN = 255;

const TRANSIENT_NETWORK_CODES = new Set([
  "ECONNABORTED",
  "ECONNREFUSED",
  "ECONNRESET",
  "EAI_AGAIN",
  "ENOTFOUND",
  "EPIPE",
  "ERR_NETWORK",
  "ETIMEDOUT",
]);

let cachedTransporter: Transporter | null = null;
let cachedMailjetEntry: {
  apiKey: string;
  apiSecret: string;
  host: string | undefined;
  timeoutMs: number;
  client: MailjetClientInstance;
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

function parseEmailAddress(raw: string): SendEmailV3_1.EmailAddressTo {
  const trimmed = raw.trim();
  const angleMatch = trimmed.match(/^(.*?)<([^<>]+)>$/);
  if (angleMatch) {
    const email = angleMatch[2].trim();
    const name = normalizeEnvValue(angleMatch[1]);
    return name ? { Email: email, Name: name } : { Email: email };
  }
  return { Email: trimmed };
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

export const getMailjetApiKey = (): string | undefined =>
  normalizeEnvValue(process.env.MAILJET_API_KEY) ??
  normalizeEnvValue(process.env.MJ_APIKEY_PUBLIC);

export const getMailjetApiSecret = (): string | undefined =>
  normalizeEnvValue(process.env.MAILJET_API_SECRET) ??
  normalizeEnvValue(process.env.MJ_APIKEY_PRIVATE);

export const isMailjetConfigured = (): boolean =>
  Boolean(getMailjetApiKey() && getMailjetApiSecret());

const resolveMailjetHost = (hostOverride?: string): string | undefined => {
  const raw =
    normalizeEnvValue(hostOverride) ??
    normalizeEnvValue(process.env.MAILJET_HOST) ??
    normalizeEnvValue(process.env.MAILJET_BASE_URL);
  if (!raw) return undefined;
  return raw.replace(/^https?:\/\//i, "").replace(/\/+$/, "") || undefined;
};

/**
 * Lazily creates and caches a Mailjet SDK client keyed by credentials, host, and timeout.
 * Lazy construction avoids throwing during ESM module evaluation before dotenv.config() runs.
 */
export const getMailjetClient = (overrides?: {
  apiKey?: string;
  apiSecret?: string;
  host?: string;
  timeoutMs?: number;
}): MailjetClientInstance => {
  const apiKey = normalizeEnvValue(overrides?.apiKey) ?? getMailjetApiKey();
  const apiSecret =
    normalizeEnvValue(overrides?.apiSecret) ?? getMailjetApiSecret();

  if (!apiKey) {
    throw new Error("MAILJET_API_KEY is not configured.");
  }
  if (!apiSecret) {
    throw new Error("MAILJET_API_SECRET is not configured.");
  }

  const host = resolveMailjetHost(overrides?.host);
  const timeoutMs = overrides?.timeoutMs ?? MAILJET_REQUEST_TIMEOUT_MS;

  if (
    cachedMailjetEntry &&
    cachedMailjetEntry.apiKey === apiKey &&
    cachedMailjetEntry.apiSecret === apiSecret &&
    cachedMailjetEntry.host === host &&
    cachedMailjetEntry.timeoutMs === timeoutMs
  ) {
    return cachedMailjetEntry.client;
  }

  const client = new MailjetCtor({
    apiKey,
    apiSecret,
    ...(host ? { config: { host } } : {}),
    options: { timeout: timeoutMs },
  });

  cachedMailjetEntry = { apiKey, apiSecret, host, timeoutMs, client };
  return client;
};

const resolveMailjetFromAddress = (overrideFrom?: string): string =>
  normalizeEnvValue(overrideFrom) ??
  normalizeEnvValue(process.env.MAILJET_FROM) ??
  normalizeEnvValue(process.env.EMAIL_FROM) ??
  DEFAULT_MAILJET_FROM;

interface MailjetErrorDetails {
  statusCode: number | null;
  code: string | undefined;
  errorCode: string | undefined;
  message: string;
  isTimeout: boolean;
}

interface MailjetThrownShape {
  statusCode?: number | null;
  code?: string;
  name?: string;
  message?: string;
  originalMessage?: string;
  ErrorMessage?: string;
  ErrorCode?: string;
  response?: {
    status?: number;
    data?: {
      ErrorMessage?: string;
      ErrorCode?: string;
      Messages?: Array<{
        Status?: string;
        Errors?: Array<{
          ErrorCode?: string;
          StatusCode?: number;
          ErrorMessage?: string;
        }>;
      }>;
    };
  } | null;
}

function extractMailjetErrorDetails(error: unknown): MailjetErrorDetails {
  const shape = (typeof error === "object" && error !== null
    ? error
    : {}) as MailjetThrownShape;

  const firstMessageError = shape.response?.data?.Messages?.[0]?.Errors?.[0];
  const rawStatus =
    typeof shape.statusCode === "number"
      ? shape.statusCode
      : typeof shape.response?.status === "number"
      ? shape.response.status
      : typeof firstMessageError?.StatusCode === "number"
      ? firstMessageError.StatusCode
      : null;

  const code = typeof shape.code === "string" ? shape.code : undefined;
  const errorCode =
    firstMessageError?.ErrorCode ??
    shape.ErrorCode ??
    shape.response?.data?.ErrorCode;

  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof shape.message === "string"
      ? shape.message
      : "Failed to send email via Mailjet.";

  const originalMessage =
    shape.originalMessage &&
    !/^Request failed with status code \d+$/i.test(shape.originalMessage)
      ? shape.originalMessage
      : undefined;

  const detailMessage =
    firstMessageError?.ErrorMessage ||
    shape.ErrorMessage ||
    shape.response?.data?.ErrorMessage ||
    originalMessage ||
    rawMessage;

  const isTimeout =
    code === "ECONNABORTED" ||
    code === "ETIMEDOUT" ||
    shape.name === "TimeoutError" ||
    shape.name === "AbortError" ||
    /timeout of \d+ms exceeded|timed out/i.test(rawMessage);

  return {
    statusCode: rawStatus,
    code,
    errorCode,
    message: detailMessage,
    isTimeout,
  };
}

function isTransientMailjetError(details: MailjetErrorDetails): boolean {
  if (details.isTimeout) {
    return true;
  }
  if (details.statusCode === 429) {
    return true;
  }
  if (details.statusCode !== null && details.statusCode >= 500) {
    return true;
  }
  if (details.code && TRANSIENT_NETWORK_CODES.has(details.code)) {
    return true;
  }
  if (
    details.statusCode === null &&
    /fetch failed|network|socket hang up|econnreset|etimedout|eai_again/i.test(
      details.message
    )
  ) {
    return true;
  }
  return false;
}

function formatMailjetError(
  details: MailjetErrorDetails,
  timeoutMs: number
): string {
  const statusLabel =
    details.statusCode !== null ? ` (${details.statusCode})` : "";

  if (details.isTimeout) {
    return `Mailjet request timed out after ${timeoutMs}ms.`;
  }
  if (details.statusCode === 401) {
    return `Mailjet authentication failed${statusLabel}: ${details.message}`;
  }
  if (details.statusCode === 403) {
    return `Mailjet authorization failed${statusLabel}: ${details.message}`;
  }
  if (details.statusCode === 429) {
    return "Email service rate limit exceeded. Please wait a moment and try again.";
  }
  return details.message || `Mailjet API error${statusLabel}`;
}

function formatResponseLevelError(
  error: SendEmailV3_1.ResponseError | undefined
): string {
  if (!error) {
    return "Mailjet rejected the email message.";
  }
  const codePrefix = error.ErrorCode ? `[${error.ErrorCode}] ` : "";
  return `${codePrefix}${error.ErrorMessage || "Mailjet rejected the email message."}`;
}

export const sendEmailViaMailjet = async (
  options: SendEmailOptions,
  overrides?: {
    apiKey?: string;
    apiSecret?: string;
    host?: string;
    client?: MailjetEmailClient;
    retryDelayMs?: number;
    timeoutMs?: number;
  }
): Promise<SendMailResult> => {
  const recipients = normalizeEmailList(options.to)
    .map(parseEmailAddress)
    .filter((addr) => Boolean(addr.Email));

  if (recipients.length === 0) {
    return {
      success: false,
      provider: "mailjet",
      error: "Recipient email address is required.",
    };
  }

  if (!options.subject.trim()) {
    return {
      success: false,
      provider: "mailjet",
      error: "Email subject is required.",
    };
  }

  if (!options.html?.trim() && !options.text?.trim()) {
    return {
      success: false,
      provider: "mailjet",
      error: "Email body (html or text) is required.",
    };
  }

  const from = parseEmailAddress(resolveMailjetFromAddress(options.from));
  if (!from.Email) {
    return {
      success: false,
      provider: "mailjet",
      error: "Sender email address is required.",
    };
  }

  const timeoutMs = overrides?.timeoutMs ?? MAILJET_REQUEST_TIMEOUT_MS;
  const retryDelayMs = overrides?.retryDelayMs ?? MAILJET_RETRY_DELAY_MS;

  let client: MailjetEmailClient;
  try {
    client =
      overrides?.client ??
      getMailjetClient({
        apiKey: overrides?.apiKey,
        apiSecret: overrides?.apiSecret,
        host: overrides?.host,
        timeoutMs,
      });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to initialize Mailjet client.";
    console.error("[Mailjet] Configuration error:", message);
    return {
      success: false,
      provider: "mailjet",
      error: message,
    };
  }

  const replyToList = normalizeEmailList(
    options.replyTo ?? normalizeEnvValue(process.env.EMAIL_REPLY_TO)
  )
    .map(parseEmailAddress)
    .filter((addr) => Boolean(addr.Email));

  const categoryTag = options.tags
    ?.find((tag) => tag.name === "category")
    ?.value?.trim();
  const rawCampaign =
    categoryTag ||
    options.tags
      ?.map((tag) => `${tag.name}:${tag.value}`)
      .join(",")
      .trim();
  const customCampaign = rawCampaign
    ? rawCampaign.slice(0, MAILJET_CUSTOM_CAMPAIGN_MAX_LEN)
    : undefined;

  const rawCustomId =
    normalizeEnvValue(options.customId) ??
    normalizeEnvValue(options.idempotencyKey);
  const customId = rawCustomId
    ? rawCustomId.slice(0, MAILJET_CUSTOM_ID_MAX_LEN)
    : undefined;

  const message: SendEmailV3_1.Message = {
    From: from,
    To: recipients,
    Subject: options.subject,
    ...(options.text?.trim() ? { TextPart: options.text } : {}),
    ...(options.html?.trim() ? { HTMLPart: options.html } : {}),
    ...(replyToList.length > 0 ? { ReplyTo: replyToList[0] } : {}),
    ...(customCampaign ? { CustomCampaign: customCampaign } : {}),
    ...(customId ? { CustomID: customId } : {}),
    ...(options.headers && Object.keys(options.headers).length > 0
      ? { Headers: options.headers }
      : {}),
  };

  const payload: SendEmailV3_1.Body = {
    Messages: [message],
  };

  for (let attempt = 1; attempt <= MAX_MAILJET_ATTEMPTS; attempt++) {
    try {
      const response = await client
        .post("send", { version: "v3.1" })
        .request<SendEmailV3_1.Response>(payload);

      const firstMessage = response.body?.Messages?.[0];
      if (!firstMessage) {
        console.error("[Mailjet] Response missing Messages[0].");
        return {
          success: false,
          provider: "mailjet",
          error: "Mailjet did not return a message result.",
        };
      }

      if (firstMessage.Status === "error") {
        const firstError = firstMessage.Errors?.[0];
        const formattedError = formatResponseLevelError(firstError);
        console.error("[Mailjet] Message rejected:", {
          attempt,
          from: from.Email,
          errorCode: firstError?.ErrorCode,
          statusCode: firstError?.StatusCode,
          message: firstError?.ErrorMessage,
        });
        return {
          success: false,
          provider: "mailjet",
          error: formattedError,
        };
      }

      if (firstMessage.Status !== "success") {
        console.error("[Mailjet] Unexpected message status:", firstMessage.Status);
        return {
          success: false,
          provider: "mailjet",
          error: `Unexpected Mailjet message status: ${String(firstMessage.Status)}`,
        };
      }

      const deliveredRecipient =
        firstMessage.To?.[0] ??
        firstMessage.Cc?.[0] ??
        firstMessage.Bcc?.[0];
      const rawMessageId =
        deliveredRecipient?.MessageID ?? deliveredRecipient?.MessageUUID;
      const messageId =
        rawMessageId !== undefined &&
        rawMessageId !== null &&
        String(rawMessageId).trim()
          ? String(rawMessageId).trim()
          : undefined;

      if (!messageId) {
        console.error("[Mailjet] Email send returned success without MessageID.");
        return {
          success: false,
          provider: "mailjet",
          error: "Mailjet did not return a message ID.",
        };
      }

      const recipientEmails = recipients.map((r) => r.Email).join(", ");
      console.log("================================================================");
      console.log(`[Mailjet] Email sent to: ${recipientEmails}`);
      console.log(`[Mailjet] Message ID: ${messageId}`);
      console.log("================================================================");

      return {
        success: true,
        messageId,
        previewUrl: false,
        provider: "mailjet",
      };
    } catch (error) {
      const details = extractMailjetErrorDetails(error);
      console.error("[Mailjet] Failed to send email:", {
        attempt,
        from: from.Email,
        statusCode: details.statusCode,
        code: details.code,
        errorCode: details.errorCode,
        message: details.message,
      });

      if (attempt < MAX_MAILJET_ATTEMPTS && isTransientMailjetError(details)) {
        if (retryDelayMs > 0) {
          await sleep(retryDelayMs * attempt);
        }
        continue;
      }

      return {
        success: false,
        provider: "mailjet",
        error: formatMailjetError(details, timeoutMs),
      };
    }
  }

  return {
    success: false,
    provider: "mailjet",
    error: "Failed to send email via Mailjet.",
  };
};

const getTransporter = async (): Promise<Transporter> => {
  if (cachedTransporter) {
    return cachedTransporter;
  }

  const nodemailer = await getNodemailerModule();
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
    const [nodemailer, transporter] = await Promise.all([
      getNodemailerModule(),
      getTransporter(),
    ]);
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
    if (isMailjetConfigured()) {
      return await sendEmailViaMailjet(options);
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
