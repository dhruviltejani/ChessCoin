import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import MailjetImport from "node-mailjet";
import {
  buildPasswordResetEmailContent,
  getMailjetApiKey,
  getMailjetApiSecret,
  getMailjetClient,
  isMailjetConfigured,
  sendEmailViaMailjet,
  sendPasswordResetEmail,
  type MailjetConstructor,
  type MailjetEmailClient,
} from "./mailService.js";

const MailjetCtor =
  (MailjetImport as unknown as { default?: MailjetConstructor }).default ??
  (MailjetImport as unknown as MailjetConstructor);

interface CapturedRequest {
  method: string | undefined;
  url: string | undefined;
  headers: http.IncomingHttpHeaders;
  body: Record<string, unknown>;
}

async function withMockMailjetServer(
  handler: (
    req: CapturedRequest,
    attempt: number
  ) => { status: number; body: unknown | string },
  fn: (host: string, requests: CapturedRequest[]) => Promise<void>
): Promise<void> {
  const requests: CapturedRequest[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const rawBody = Buffer.concat(chunks).toString("utf8");
      const parsedBody = rawBody
        ? (JSON.parse(rawBody) as Record<string, unknown>)
        : {};
      const captured: CapturedRequest = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: parsedBody,
      };
      requests.push(captured);

      const reply = handler(captured, requests.length);
      res.writeHead(reply.status, { "Content-Type": "application/json" });
      res.end(
        typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body)
      );
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  const host = `127.0.0.1:${address.port}`;

  const requestStatic = MailjetCtor.Request as unknown as { protocol: string };
  const prevProtocol = requestStatic.protocol;
  requestStatic.protocol = "http://";

  try {
    await fn(host, requests);
  } finally {
    requestStatic.protocol = prevProtocol;
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
}

describe("mailService Mailjet integration", () => {
  const savedEnv = {
    MAILJET_API_KEY: process.env.MAILJET_API_KEY,
    MAILJET_API_SECRET: process.env.MAILJET_API_SECRET,
    MJ_APIKEY_PUBLIC: process.env.MJ_APIKEY_PUBLIC,
    MJ_APIKEY_PRIVATE: process.env.MJ_APIKEY_PRIVATE,
    MAILJET_HOST: process.env.MAILJET_HOST,
    MAILJET_BASE_URL: process.env.MAILJET_BASE_URL,
    MAILJET_FROM: process.env.MAILJET_FROM,
    EMAIL_FROM: process.env.EMAIL_FROM,
    EMAIL_REPLY_TO: process.env.EMAIL_REPLY_TO,
  };

  beforeEach(() => {
    delete process.env.MAILJET_API_KEY;
    delete process.env.MAILJET_API_SECRET;
    delete process.env.MJ_APIKEY_PUBLIC;
    delete process.env.MJ_APIKEY_PRIVATE;
    delete process.env.MAILJET_HOST;
    delete process.env.MAILJET_BASE_URL;
    delete process.env.MAILJET_FROM;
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

  it("normalizes quoted env values, supports MJ_* fallback, and caches Mailjet client", () => {
    assert.equal(isMailjetConfigured(), false);
    assert.throws(() => getMailjetClient(), /MAILJET_API_KEY is not configured/);

    process.env.MAILJET_API_KEY = '  "mj_pub_alpha"  ';
    assert.equal(isMailjetConfigured(), false);
    assert.throws(() => getMailjetClient(), /MAILJET_API_SECRET is not configured/);

    process.env.MAILJET_API_SECRET = " 'mj_priv_alpha' ";
    process.env.MAILJET_BASE_URL = "https://api.us.mailjet.com/";
    assert.equal(isMailjetConfigured(), true);
    assert.equal(getMailjetApiKey(), "mj_pub_alpha");
    assert.equal(getMailjetApiSecret(), "mj_priv_alpha");

    const clientA = getMailjetClient();
    const clientB = getMailjetClient();
    assert.equal(clientA, clientB);
    assert.equal(clientA.getConfig().host, "api.us.mailjet.com");

    process.env.MAILJET_API_KEY = "mj_pub_beta";
    const clientC = getMailjetClient();
    assert.notEqual(clientC, clientA);

    delete process.env.MAILJET_API_KEY;
    delete process.env.MAILJET_API_SECRET;
    process.env.MJ_APIKEY_PUBLIC = "mj_env_pub";
    process.env.MJ_APIKEY_PRIVATE = "mj_env_priv";
    assert.equal(isMailjetConfigured(), true);
    assert.equal(getMailjetApiKey(), "mj_env_pub");
    assert.equal(getMailjetApiSecret(), "mj_env_priv");
  });

  it("sends password reset email via the real node-mailjet SDK without errors", async () => {
    await withMockMailjetServer(
      () => ({
        status: 200,
        body:
          '{"Messages":[{"Status":"success","CustomID":"","To":[{"Email":"player@example.com","MessageUUID":"uuid-ok-001","MessageID":288230388105590448,"MessageHref":"https://api.mailjet.com/v3/REST/message/288230388105590448"}],"Cc":[],"Bcc":[]}]}',
      }),
      async (host, requests) => {
        process.env.MAILJET_API_KEY = "mj_pub_live";
        process.env.MAILJET_API_SECRET = "mj_priv_live";
        process.env.MAILJET_HOST = host;
        process.env.EMAIL_FROM = '"ChessCoin Security <security@chesscoin.org>"';

        const result = await sendPasswordResetEmail(
          "player@example.com",
          'Grand<Master> & "Co"',
          "https://chesscoin.test/reset-password?token=abc123&mode=1"
        );

        assert.equal(result.success, true);
        assert.equal(result.provider, "mailjet");
        assert.equal(result.messageId, "288230388105590448");
        assert.equal(result.previewUrl, false);
        assert.equal(requests.length, 1);

        const req = requests[0];
        assert.equal(req.method, "POST");
        assert.equal(req.url, "/v3.1/send");
        assert.equal(
          req.headers.authorization,
          `Basic ${Buffer.from("mj_pub_live:mj_priv_live").toString("base64")}`
        );

        const messages = req.body.Messages as Array<Record<string, unknown>>;
        assert.equal(messages.length, 1);
        const msg = messages[0];
        assert.deepEqual(msg.From, {
          Email: "security@chesscoin.org",
          Name: "ChessCoin Security",
        });
        assert.deepEqual(msg.To, [{ Email: "player@example.com" }]);
        assert.equal(msg.Subject, "Reset Your ChessCoin Password");
        assert.equal(msg.CustomCampaign, "password_reset");
        assert.match(String(msg.HTMLPart), /Grand&lt;Master&gt; &amp; &quot;Co&quot;/);
        assert.match(
          String(msg.HTMLPart),
          /https:\/\/chesscoin\.test\/reset-password\?token=abc123&amp;mode=1/
        );
      }
    );
  });

  it("does not retry non-transient 400 sender validation errors and surfaces Mailjet message", async () => {
    await withMockMailjetServer(
      () => ({
        status: 400,
        body: {
          Messages: [
            {
              Status: "error",
              Errors: [
                {
                  ErrorIdentifier: "err-001",
                  ErrorCode: "send-0006",
                  StatusCode: 400,
                  ErrorMessage: "Sender email address is not validated in Mailjet.",
                  ErrorRelatedTo: ["From"],
                },
              ],
            },
          ],
        },
      }),
      async (host, requests) => {
        process.env.MAILJET_API_KEY = "mj_pub_live";
        process.env.MAILJET_API_SECRET = "mj_priv_live";
        process.env.MAILJET_HOST = host;

        const result = await sendPasswordResetEmail(
          "other@example.com",
          "Opponent",
          "https://chesscoin.test/reset-password?token=tok"
        );

        assert.equal(result.success, false);
        assert.equal(result.provider, "mailjet");
        assert.equal(requests.length, 1);
        assert.match(result.error || "", /not validated/i);
      }
    );
  });

  it("does not retry 401 authentication errors and formats clear auth failure", async () => {
    await withMockMailjetServer(
      () => ({
        status: 401,
        body: {
          ErrorIdentifier: "err-auth-401",
          ErrorCode: "mj-0001",
          StatusCode: 401,
          ErrorMessage: "API key authentication/authorization failure.",
        },
      }),
      async (host, requests) => {
        process.env.MAILJET_API_KEY = "bad_pub";
        process.env.MAILJET_API_SECRET = "bad_priv";
        process.env.MAILJET_HOST = host;

        const result = await sendEmailViaMailjet({
          to: "player@example.com",
          subject: "Auth Check",
          html: "<p>Hi</p>",
          text: "Hi",
        });

        assert.equal(result.success, false);
        assert.equal(result.provider, "mailjet");
        assert.equal(requests.length, 1);
        assert.match(result.error || "", /authentication failed \(401\)/i);
      }
    );
  });

  it("handles 200 OK message-level validation error status without retrying", async () => {
    await withMockMailjetServer(
      () => ({
        status: 200,
        body: {
          Messages: [
            {
              Status: "error",
              Errors: [
                {
                  ErrorIdentifier: "err-msg-001",
                  ErrorCode: "send-0003",
                  StatusCode: 400,
                  ErrorMessage: "At least one recipient must be provided.",
                  ErrorRelatedTo: ["To"],
                },
              ],
            },
          ],
        },
      }),
      async (host, requests) => {
        process.env.MAILJET_API_KEY = "mj_pub_live";
        process.env.MAILJET_API_SECRET = "mj_priv_live";
        process.env.MAILJET_HOST = host;

        const result = await sendEmailViaMailjet({
          to: "player@example.com",
          subject: "Subject",
          html: "<p>Hi</p>",
          text: "Hi",
        });

        assert.equal(result.success, false);
        assert.equal(result.provider, "mailjet");
        assert.equal(requests.length, 1);
        assert.match(result.error || "", /\[send-0003\]/);
      }
    );
  });

  it("retries transient 429 rate-limit errors once and succeeds on retry", async () => {
    await withMockMailjetServer(
      (_req, attempt) => {
        if (attempt === 1) {
          return {
            status: 429,
            body: {
              ErrorIdentifier: "err-429",
              ErrorCode: "mj-0009",
              StatusCode: 429,
              ErrorMessage: "Too many requests",
            },
          };
        }
        return {
          status: 200,
          body: {
            Messages: [
              {
                Status: "success",
                CustomID: "retry-key-1",
                To: [
                  {
                    Email: "player@example.com",
                    MessageUUID: "uuid-retry-002",
                    MessageID: 9988776655,
                    MessageHref: "",
                  },
                ],
                Cc: [],
                Bcc: [],
              },
            ],
          },
        };
      },
      async (host, requests) => {
        process.env.MAILJET_API_KEY = "mj_pub_live";
        process.env.MAILJET_API_SECRET = "mj_priv_live";
        process.env.MAILJET_HOST = host;

        const result = await sendEmailViaMailjet(
          {
            to: "player@example.com",
            subject: "Reset Password",
            html: "<p>Reset</p>",
            text: "Reset",
            idempotencyKey: "retry-key-1",
            replyTo: "ChessCoin Support <support@chesscoin.org>",
          },
          { retryDelayMs: 10 }
        );

        assert.equal(result.success, true);
        assert.equal(result.messageId, "9988776655");
        assert.equal(requests.length, 2);

        const firstMessages = requests[0].body.Messages as Array<Record<string, unknown>>;
        assert.equal(firstMessages[0].CustomID, "retry-key-1");
        assert.deepEqual(firstMessages[0].ReplyTo, {
          Email: "support@chesscoin.org",
          Name: "ChessCoin Support",
        });
      }
    );
  });

  it("validates recipients, subject, body, and handles thrown client errors safely", async () => {
    const emptyTo = await sendEmailViaMailjet({
      to: "   ",
      subject: "Subject",
      html: "<p>Hi</p>",
      text: "Hi",
    });
    assert.equal(emptyTo.success, false);
    assert.match(emptyTo.error || "", /Recipient/i);

    const emptySubject = await sendEmailViaMailjet({
      to: "user@example.com",
      subject: "  ",
      html: "<p>Hi</p>",
      text: "Hi",
    });
    assert.equal(emptySubject.success, false);
    assert.match(emptySubject.error || "", /subject/i);

    const emptyBody = await sendEmailViaMailjet({
      to: "user@example.com",
      subject: "Subject",
      html: "  ",
      text: "  ",
    });
    assert.equal(emptyBody.success, false);
    assert.match(emptyBody.error || "", /body/i);

    let calls = 0;
    const throwingClient: MailjetEmailClient = {
      post() {
        return {
          async request<Body>() {
            calls += 1;
            if (calls === 1) {
              throw new Error("fetch failed: network glitch");
            }
            return {
              body: {
                Messages: [
                  {
                    Status: "success",
                    CustomID: "",
                    Errors: [],
                    To: [
                      {
                        Email: "user@example.com",
                        MessageUUID: "uuid-rec-003",
                        MessageID: 1234567890,
                        MessageHref: "",
                      },
                    ],
                    Cc: [],
                    Bcc: [],
                  },
                ],
              } as unknown as Body,
            };
          },
        };
      },
    };

    const recovered = await sendEmailViaMailjet(
      {
        to: "user@example.com",
        subject: "Subject",
        html: "<p>Hi</p>",
        text: "Hi",
      },
      { client: throwingClient, retryDelayMs: 5 }
    );
    assert.equal(recovered.success, true);
    assert.equal(recovered.messageId, "1234567890");
    assert.equal(calls, 2);
  });

  it("handles request timeout cleanly without throwing unhandled rejections", async () => {
    const server = http.createServer((_req, _res) => {
      // Intentionally leave response open to trigger Axios timeout
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const host = `127.0.0.1:${address.port}`;

    const requestStatic = MailjetCtor.Request as unknown as { protocol: string };
    const prevProtocol = requestStatic.protocol;
    requestStatic.protocol = "http://";

    try {
      process.env.MAILJET_API_KEY = "mj_pub_live";
      process.env.MAILJET_API_SECRET = "mj_priv_live";
      process.env.MAILJET_HOST = host;

      const result = await sendEmailViaMailjet(
        {
          to: "player@example.com",
          subject: "Timeout Test",
          html: "<p>Test</p>",
          text: "Test",
        },
        { timeoutMs: 40, retryDelayMs: 5 }
      );

      assert.equal(result.success, false);
      assert.equal(result.provider, "mailjet");
      assert.match(result.error || "", /timed out/i);
    } finally {
      requestStatic.protocol = prevProtocol;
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
