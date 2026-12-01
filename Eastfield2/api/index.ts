import pg from "pg";
import { databaseConnectionOptions } from "../server/database-tls.js";
import { postgres } from "../server/db.js";
import { createApp } from "../server/app.js";
let handler: ReturnType<typeof createApp> | undefined;

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      if (!handler) {
        if (!process.env.DATABASE_URL)
          throw new Error("Missing database configuration");
        const production = process.env.VERCEL_ENV === "production";
        const demo = process.env.APP_MODE === "demo";
        if (demo && production)
          throw new Error("Demo mode is disabled in production");
        const pool = new pg.Pool({
          ...databaseConnectionOptions(process.env.DATABASE_URL),
          max: 3,
          idleTimeoutMillis: 10000,
          connectionTimeoutMillis: 10000,
        });
        pool.on("error", () =>
          console.error("Database connection interrupted"),
        );
        handler = createApp(postgres(pool), {
          sendReset:
            process.env.RESEND_API_KEY &&
            process.env.RESET_EMAIL_FROM &&
            process.env.APP_ORIGIN
              ? async (email, token) => {
                  const link = new URL("/", process.env.APP_ORIGIN);
                  if (link.protocol !== "https:")
                    throw new Error("HTTPS origin required");
                  link.hash = "reset=" + token;
                  const response = await fetch(
                    "https://api.resend.com/emails",
                    {
                      method: "POST",
                      headers: {
                        Authorization: "Bearer " + process.env.RESEND_API_KEY,
                        "Content-Type": "application/json",
                      },
                      body: JSON.stringify({
                        from: process.env.RESET_EMAIL_FROM,
                        to: [email],
                        subject: "Reset your Eastfield password",
                        text: `Reset your password: ${link.href}\nThis single-use link expires in 20 minutes. If you did not request it, ignore this email.`,
                      }),
                      signal: AbortSignal.timeout(10000),
                    },
                  );
                  if (!response.ok)
                    throw new Error("Email delivery unavailable");
                }
              : undefined,
          demo,
          production,
          origin: process.env.APP_ORIGIN || undefined,
          yocoKey: process.env.YOCO_SECRET_KEY,
          webhookSecret: process.env.YOCO_WEBHOOK_SECRET,
          payfastMerchantId: process.env.PAYFAST_MERCHANT_ID,
          payfastMerchantKey: process.env.PAYFAST_MERCHANT_KEY,
          payfastPassphrase: process.env.PAYFAST_PASSPHRASE,
          payfastSandbox: process.env.PAYFAST_SANDBOX !== "false",
          livePayments: process.env.LIVE_PAYMENTS === "true",
        });
      }
      const url = new URL(request.url);
      const route = url.searchParams.get("__route");
      if (route !== null) {
        url.pathname = "/api/" + route.replace(/^\/+/, "");
        url.searchParams.delete("__route");
      }
      return await handler(
        new Request(url, request),
        process.env.VERCEL === "1"
          ? request.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim()
          : undefined,
      );
    } catch {
      console.error(
        "API unavailable: check database migrations and environment configuration",
      );
      return Response.json(
        {
          error:
            "The server is not configured yet. See the Vercel deployment guide.",
        },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
  },
};
