import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import {
  buildPasswordResetEmailContent,
  getResendApiKey,
  getResendClient,
  isResendConfigured,
  sendEmailViaResend,
  sendPasswordResetEmail,
  type ResendEmailClient,
} from "./mailService.js";

interface CapturedRequest {
  method: string | undefined;
  url: string | undefined;
  headers: http.IncomingHttpHeaders;
  body: Record<string, unknown>;
}

async function withMockResendServer(
  handler: (
    req: CapturedRequest,
    attempt: number
  ) => { status: number; body: unknown },
  fn: (baseUrl: string, requests: CapturedRequest[]) => Promise<void>
): Promise<void> {
  const requests: CapturedRequest[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const rawBody = Buffer.concat(chunks).toString("utf8");
      const parsedBody = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
      const captured: CapturedRequest = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: parsedBody,
      };
      requests.push(captured);

      const reply = handler(captured, requests.length);
      res.writeHead(reply.status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(reply.body));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    await fn(baseUrl, requests);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
}

describe("mailService Resend integration", () => {
  const savedEnv = {
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    RESEND_BASE_URL: process.env.RESEND_BASE_URL,
    RESEND_FROM: process.env.RESEND_FROM,
    EMAIL_FROM: process.env.EMAIL_FROM,
    EMAIL_REPLY_TO: process.env.EMAIL_REPLY_TO,
  };

  beforeEach(() => {
    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_BASE_URL;
    delete process.env.RESEND_FROM;
    delete process.env.EMAIL_FROM;
    delete process.env.EMAIL_REPLY_TO;
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  it("normalizes quoted env values and caches Resend client by key and baseUrl", () => {
    assert.equal(isResendConfigured(), false);
    assert.throws(() => getResendClient(), /RESEND_API_KEY is not configured/);

    process.env.RESEND_API_KEY = '  "re_test_alpha"  ';
    process.env.RESEND_BASE_URL = "http://127.0.0.1:4010";
    assert.equal(isResendConfigured(), true);
    assert.equal(getResendApiKey(), "re_test_alpha");

    const clientA = getResendClient();
    const clientB = getResendClient();
    assert.equal(clientA, clientB);

    process.env.RESEND_API_KEY = "re_test_beta";
    const clientC = getResendClient();
    assert.notEqual(clientC, clientA);
  });

  it("sends password reset email via the real Resend SDK without errors", async () => {
    await withMockResendServer(
      () => ({ status: 200, body: { id: "email_ok_001" } }),
      async (baseUrl, requests) => {
        process.env.RESEND_API_KEY = "re_live_mock_key";
        process.env.RESEND_BASE_URL = baseUrl;
        process.env.EMAIL_FROM = '"ChessCoin Security <onboarding@resend.dev>"';

        const result = await sendPasswordResetEmail(
          "player@example.com",
          'Grand<Master> & "Co"',
          "https://chesscoin.test/reset-password?token=abc123&mode=1"
        );

        assert.equal(result.success, true);
        assert.equal(result.provider, "resend");
        assert.equal(result.messageId, "email_ok_001");
        assert.equal(result.previewUrl, false);
        assert.equal(requests.length, 1);

        const req = requests[0];
        assert.equal(req.method, "POST");
        assert.equal(req.url, "/emails");
        assert.equal(req.headers.authorization, "Bearer re_live_mock_key");
        assert.ok(typeof req.headers["idempotency-key"] === "string");
        assert.equal(req.body.from, "ChessCoin Security <onboarding@resend.dev>");
        assert.deepEqual(req.body.to, ["player@example.com"]);
        assert.equal(req.body.subject, "Reset Your ChessCoin Password");
        assert.deepEqual(req.body.tags, [
          { name: "category", value: "password_reset" },
        ]);
        assert.match(String(req.body.html), /Grand&lt;Master&gt; &amp; &quot;Co&quot;/);
        assert.match(
          String(req.body.html),
          /https:\/\/chesscoin\.test\/reset-password\?token=abc123&amp;mode=1/
        );
      }
    );
  });

  it("does not retry non-transient 403 validation errors and surfaces Resend message", async () => {
    await withMockResendServer(
      () => ({
        status: 403,
        body: {
          statusCode: 403,
          name: "validation_error",
          message: "You can only send testing emails to your own email address.",
        },
      }),
      async (baseUrl, requests) => {
        process.env.RESEND_API_KEY = "re_live_mock_key";
        process.env.RESEND_BASE_URL = baseUrl;

        const result = await sendPasswordResetEmail(
          "other@example.com",
          "Opponent",
          "https://chesscoin.test/reset-password?token=tok"
        );

        assert.equal(result.success, false);
        assert.equal(result.provider, "resend");
        assert.equal(requests.length, 1);
        assert.match(result.error || "", /testing emails/i);
      }
    );
  });

  it("retries transient 429 rate-limit errors once with the same idempotency key", async () => {
    await withMockResendServer(
      (_req, attempt) => {
        if (attempt === 1) {
          return {
            status: 429,
            body: {
              statusCode: 429,
              name: "rate_limit_exceeded",
              message: "Too many requests",
            },
          };
        }
        return {
          status: 200,
          body: { id: "email_retry_002" },
        };
      },
      async (baseUrl, requests) => {
        process.env.RESEND_API_KEY = "re_live_mock_key";
        process.env.RESEND_BASE_URL = baseUrl;

        const result = await sendEmailViaResend(
          {
            to: "player@example.com",
            subject: "Reset Password",
            html: "<p>Reset</p>",
            text: "Reset",
          },
          { retryDelayMs: 10 }
        );

        assert.equal(result.success, true);
        assert.equal(result.messageId, "email_retry_002");
        assert.equal(requests.length, 2);
        assert.equal(
          requests[0].headers["idempotency-key"],
          requests[1].headers["idempotency-key"]
        );
      }
    );
  });

  it("validates recipients, subject, body, and handles thrown client errors safely", async () => {
    const emptyTo = await sendEmailViaResend({
      to: "   ",
      subject: "Subject",
      html: "<p>Hi</p>",
      text: "Hi",
    });
    assert.equal(emptyTo.success, false);
    assert.match(emptyTo.error || "", /Recipient/i);

    const emptySubject = await sendEmailViaResend({
      to: "user@example.com",
      subject: "  ",
      html: "<p>Hi</p>",
      text: "Hi",
    });
    assert.equal(emptySubject.success, false);
    assert.match(emptySubject.error || "", /subject/i);

    let calls = 0;
    const throwingClient: ResendEmailClient = {
      emails: {
        async send() {
          calls += 1;
          if (calls === 1) {
            throw new Error("fetch failed: network glitch");
          }
          return {
            data: { id: "email_recovered_003" },
            error: null,
            headers: null,
          };
        },
      },
    };

    const recovered = await sendEmailViaResend(
      {
        to: "user@example.com",
        subject: "Subject",
        html: "<p>Hi</p>",
        text: "Hi",
      },
      { client: throwingClient, retryDelayMs: 5 }
    );
    assert.equal(recovered.success, true);
    assert.equal(recovered.messageId, "email_recovered_003");
    assert.equal(calls, 2);
  });

  it("handles request timeout cleanly without throwing unhandled rejections", async () => {
    const server = http.createServer((_req, _res) => {
      // Intentionally leave response open to trigger AbortSignal.timeout
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      process.env.RESEND_API_KEY = "re_live_mock_key";
      process.env.RESEND_BASE_URL = baseUrl;

      const result = await sendEmailViaResend(
        {
          to: "player@example.com",
          subject: "Timeout Test",
          html: "<p>Test</p>",
          text: "Test",
        },
        { timeoutMs: 40, retryDelayMs: 5 }
      );

      assert.equal(result.success, false);
      assert.equal(result.provider, "resend");
      assert.match(result.error || "", /timed out/i);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
  });

  it("escapes HTML in password reset email content while keeping text plain", () => {
    const content = buildPasswordResetEmailContent(
      `<img src=x onerror=alert(1)>`,
      `https://chesscoin.test/reset?a=1&b=2`
    );

    assert.equal(content.subject, "Reset Your ChessCoin Password");
    assert.match(content.textContent, /Hello <img src=x onerror=alert\(1\)>,/);
    assert.match(content.textContent, /https:\/\/chesscoin\.test\/reset\?a=1&b=2/);
    assert.match(content.htmlContent, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.doesNotMatch(content.htmlContent, /<img src=x/);
  });
});
