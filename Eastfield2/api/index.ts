import pg from "pg";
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
          connectionString: process.env.DATABASE_URL,
          max: 3,
          idleTimeoutMillis: 10000,
          connectionTimeoutMillis: 10000,
        });
        pool.on("error", () =>
          console.error("Database connection interrupted"),
        );
        handler = createApp(postgres(pool), {
          demo,
          production,
          origin: process.env.APP_ORIGIN || undefined,
          yocoKey: process.env.YOCO_SECRET_KEY,
          webhookSecret: process.env.YOCO_WEBHOOK_SECRET,
          livePayments: process.env.LIVE_PAYMENTS === "true",
        });
      }
      const url = new URL(request.url);
      const route = url.searchParams.get("__route");
      if (route !== null) {
        url.pathname = "/api/" + route.replace(/^\/+/, "");
        url.searchParams.delete("__route");
      }
      return await handler(new Request(url, request));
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
