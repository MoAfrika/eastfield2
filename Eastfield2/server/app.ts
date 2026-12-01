import {
  randomUUID,
  randomBytes,
  createHash,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { one, rows, type Database, type SQL } from "./db.js";
import {
  createCheckout,
  verifyWebhook,
  refundCheckout,
  createPayFastCheckout,
  parsePayFastNotification,
  verifyPayFastSignature,
  validatePayFastNotification,
  isPayFastSourceIp,
} from "./payments.js";
export type Config = {
  demo: boolean;
  origin?: string;
  yocoKey?: string;
  webhookSecret?: string;
  payfastMerchantId?: string;
  payfastMerchantKey?: string;
  payfastPassphrase?: string;
  payfastSandbox?: boolean;
  livePayments?: boolean;
  production?: boolean;
  sendReset?: (email: string, token: string) => Promise<void>;
};
const id = () => randomUUID(),
  hash = (s: string) => createHash("sha256").update(s).digest("hex");
const derive = (password: string, salt: string): Promise<Buffer> =>
  new Promise((resolve, reject) =>
    scrypt(password, salt, 64, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );
async function passwordHash(password: string) {
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + (await derive(password, salt)).toString("hex");
}
function passwordInput(value: unknown, minimum = 1) {
  if (typeof value !== "string" || value.length < minimum || value.length > 256)
    fail(400, `Use between ${minimum} and 256 characters for your password.`);
  return value as string;
}
async function limitedBody(req: Request, limit: number) {
  if (Number(req.headers.get("content-length")) > limit)
    fail(413, "Request too large.");
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > limit) {
        await reader.cancel();
        fail(413, "Request too large.");
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString("utf8");
}
async function throttle(db: SQL, key: string, limit: number) {
  const row = await one(
    db,
    "INSERT INTO rate_limits VALUES($1,1,now()) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN rate_limits.window_at<now()-interval '15 minutes' THEN 1 ELSE rate_limits.count+1 END,window_at=CASE WHEN rate_limits.window_at<now()-interval '15 minutes' THEN now() ELSE rate_limits.window_at END RETURNING count",
    [key],
  );
  if (row.count > limit)
    fail(429, "Too many attempts. Please try again in 15 minutes.");
}
const states = [
  "Booked",
  "Checked in",
  "Washing",
  "Quality check",
  "Ready",
  "Completed",
];
class Failure extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const fail = (code: number, msg: string): never => {
  throw new Failure(code, msg);
};
const requireRole = (u: any, ...roles: string[]) => {
  if (!u) fail(401, "Please sign in to continue.");
  if (!roles.includes(u.role))
    fail(403, "You do not have permission for this action.");
};
const text = (v: any, max = 120) =>
  typeof v === "string" && v.trim().length > 0 && v.length <= max
    ? v.trim()
    : fail(400, "Please complete the required fields.");
const number = (v: any, min: number, max: number) =>
  (typeof v === "number" || (typeof v === "string" && v.trim() !== "")) &&
  Number.isInteger(Number(v)) &&
  Number(v) >= min &&
  Number(v) <= max
    ? Number(v)
    : fail(400, "Enter a value within the allowed range.");
export const businessDate = (v: any = Date.now()) =>
  new Date(+new Date(v) + 7200000).toISOString().slice(0, 10);
const stamp = async (
  q: SQL,
  u: any,
  action: string,
  entity: string,
  detail: any = {},
) =>
  q.query("INSERT INTO audit_events VALUES($1,$2,$3,$4,$5,now())", [
    id(),
    u.id,
    action,
    entity,
    detail,
  ]);
async function notify(q: SQL, b: any, message: string) {
  await q.query(
    "INSERT INTO notifications(id,user_id,booking_id,message) VALUES($1,$2,$3,$4)",
    [id(), b.user_id, b.id, message],
  );
}
async function earned(q: SQL, b: any) {
  if (b.status !== "Completed" || b.payment_status !== "paid") return;
  await q.query(
    "INSERT INTO loyalty_transactions(id,user_id,booking_id,kind,stamps) SELECT $1,$2,$3,'earn',1 WHERE NOT EXISTS(SELECT 1 FROM loyalty_transactions WHERE booking_id=$3 AND kind='redeem') ON CONFLICT(booking_id,kind) DO NOTHING",
    [id(), b.user_id, b.id],
  );
  if (b.total <= 0) return;
  const referral = await one(
    q,
    "UPDATE referrals SET rewarded_booking=$2 WHERE referred_id=$1 AND rewarded_booking IS NULL RETURNING *",
    [b.user_id, b.id],
  );
  if (!referral) return;
  for (const uid of [referral.referrer_id, referral.referred_id]) {
    const code = "FRIEND-" + id().replaceAll("-", "").toUpperCase();
    await q.query("INSERT INTO promotions(code,discount) VALUES($1,10)", [
      code,
    ]);
    await q.query("INSERT INTO referral_vouchers VALUES($1,$2,$3)", [
      code,
      uid,
      b.id,
    ]);
    await notify(
      q,
      { id: b.id, user_id: uid },
      "Your referral earned a 10% voucher: " +
        code +
        ". Apply it as a promo on your next booking.",
    );
  }
}
async function expire(q: SQL) {
  await q.query(
    "UPDATE bookings SET status='Expired' WHERE status='Booked' AND payment_status='unpaid' AND hold_until<now()",
  );
  await q.query(
    "INSERT INTO loyalty_transactions(id,user_id,booking_id,kind,stamps) SELECT 'restore-'||l.booking_id,l.user_id,l.booking_id,'restore',-l.stamps FROM loyalty_transactions l JOIN bookings b ON b.id=l.booking_id WHERE b.status='Expired' AND l.kind='redeem' ON CONFLICT(booking_id,kind) DO NOTHING",
  );
  await q.query("UPDATE waitlist_entries SET status='expired',updated_at=now() WHERE status='waiting' AND preferred_date<((now() AT TIME ZONE 'Africa/Johannesburg')::date) OR status='offered' AND offered_expires_at<now()");
}
async function location(q: SQL, lock = false) {
  return one(
    q,
    `SELECT * FROM locations WHERE id='main'${lock ? " FOR UPDATE" : ""}`,
  );
}
async function quote(q: SQL, b: any, u?: any) {
  if (
    b.extras !== undefined &&
    (!Array.isArray(b.extras) ||
      b.extras.length > 30 ||
      b.extras.some((x: unknown) => typeof x !== "string"))
  )
    fail(400, "Choose valid extras.");
  const s = await one(
    q,
    "SELECT * FROM services WHERE id=$1 AND active=true AND extra=false",
    [b.serviceId],
  );
  if (!s) fail(400, "Choose an available service.");
  if (!["standard", "suv"].includes(b.category))
    fail(400, "Choose a vehicle category.");
  const loc = await location(q),
    extras = [];
  for (const eid of [...new Set(b.extras || [])] as string[]) {
    const ex = await one(
      q,
      "SELECT * FROM services WHERE id=$1 AND active=true AND extra=true",
      [eid],
    );
    if (!ex) fail(400, "An extra is no longer available.");
    extras.push(ex);
  }
  let total =
    s.price +
    extras.reduce((a, x) => a + x.price, 0) +
    (b.category === "suv" ? loc.settings.suvSurcharge : 0);
  let discount = 0;
  if (b.promo) {
    const p = await one(
      q,
      "SELECT * FROM promotions WHERE code=$1 AND active=true",
      [String(b.promo).toUpperCase()],
    );
    if (!p) fail(400, "This promotion is not available.");
    const owner = await one(
      q,
      "SELECT user_id FROM referral_vouchers WHERE code=$1",
      [p.code],
    );
    if (owner && owner.user_id !== u?.id)
      fail(403, "This voucher belongs to another customer.");
    if (
      u &&
      (await one(q, "SELECT id FROM redemptions WHERE user_id=$1 AND code=$2", [
        u.id,
        p.code,
      ]))
    )
      fail(409, "You have already used this promotion.");
    discount = Math.round((total * p.discount) / 100);
    total -= discount;
  }
  if (b.reward) {
    if (!u) fail(401, "Sign in to use a reward.");
    const balance = await one(
      q,
      "SELECT coalesce(sum(stamps),0)::integer AS balance FROM loyalty_transactions WHERE user_id=$1",
      [u.id],
    );
    if (balance.balance < loc.settings.loyaltyTarget)
      fail(400, "You need more stamps to redeem a reward.");
    if (b.promo) fail(400, "Choose either a reward or a promotion.");
    discount = s.price + (b.category === "suv" ? loc.settings.suvSurcharge : 0);
    total -= discount;
  }
  return {
    service: s,
    extras,
    total,
    discount,
    duration: s.duration + extras.reduce((a, x) => a + x.duration, 0),
    settings: loc.settings,
  };
}
async function reserve(
  q: SQL,
  start: string,
  duration: number,
  settings: any,
  exclude = "",
  override = false,
): Promise<{ start: Date; end: Date; bay: number }> {
  const d = new Date(start);
  if (!Number.isFinite(+d)) fail(400, "Choose a valid date and time.");
  if (+d < Date.now() - 60000 || +d > Date.now() + 90 * 86400000)
    fail(400, "Choose a future time within the next 90 days.");
  const local = new Date(+d + 7200000),
    minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  if (local.getUTCSeconds() !== 0 || minutes % 15 !== 0)
    fail(400, "Choose a listed time slot.");
  const date = businessDate(d);
  if (
    settings.closedDates.includes(date) ||
    minutes < settings.open * 60 ||
    minutes + duration + settings.buffer > settings.close * 60
  )
    fail(409, "This time is outside available opening hours.");
  const end = new Date(+d + (duration + settings.buffer) * 60000);
  const busy = await rows(
    q,
    "SELECT bay FROM bookings WHERE location_id='main' AND id<>$1 AND status NOT IN ('Cancelled','No-show','Expired','Completed') AND start_at<$3 AND end_at>$2",
    [exclude, d, end],
  );
  for (let bay = 1; bay <= settings.capacity; bay++)
    if (!busy.some((x) => x.bay === bay)) return { start: d, end, bay };
  if (override) return { start: d, end, bay: settings.capacity + 1 };
  return fail(409, "That slot has just filled up. Please choose another time.");
}
export function createApp(db: Database, config: Config) {
  if (config.demo && config.production)
    throw new Error("Demo mode is forbidden in a production deployment.");
  return async function handle(
    req: Request,
    clientIp?: string,
  ): Promise<Response> {
    let responseHeaders: Record<string, string> = {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
    };
    try {
      const url = new URL(req.url),
        path = url.pathname.replace(/^\/api/, "");
      if (!["GET", "POST"].includes(req.method)) {
        responseHeaders.Allow = "GET, POST";
        fail(405, "Method not allowed.");
      }
      if (path.startsWith("/auth/") && req.method === "POST" && clientIp)
        await throttle(db, "auth-ip:" + hash(clientIp), 60);
      const cookie = req.headers
        .get("cookie")
        ?.match(/(?:^|;\s*)ef_session=([^;]+)/)?.[1];
      let user = cookie
        ? await one(
            db,
            "SELECT p.id,p.name,p.email,p.role,p.location_id,p.marketing_consent,p.phone,p.whatsapp_service_updates FROM sessions s JOIN profiles p ON p.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now()",
            [hash(cookie)],
          )
        : null;
      const raw =
        req.method === "POST"
          ? await limitedBody(req, path === "/booking/photo" ? 500000 : 32000)
          : "";
      if (raw.length > (path === "/booking/photo" ? 500000 : 32000))
        fail(413, "Request too large.");
      const webhook = path === "/webhook/yoco" || path === "/webhook/payfast";
      if (req.method === "POST" && !webhook) {
        const origin = req.headers.get("origin");
        if (!origin || origin !== (config.origin || url.origin))
          fail(403, "This request must come from the app.");
        if (
          req.headers.get("content-type")?.split(";")[0] !== "application/json"
        )
          fail(415, "JSON required.");
      }
      let b: any = {};
      if (raw && !webhook) {
        try {
          b = JSON.parse(raw);
          if (!b || typeof b !== "object" || Array.isArray(b))
            fail(400, "Invalid request.");
        } catch {
          fail(400, "Invalid request.");
        }
      }
      const result = await (async () => {
        if (path === "/catalog" && req.method === "GET") {
          const loc = await location(db);
          const payfastReady = !!(
            config.payfastMerchantId &&
            config.payfastMerchantKey &&
            config.payfastPassphrase
          );
          const yocoReady = !!config.yocoKey;
          const onlineReady = payfastReady || yocoReady;
          return {
            settings: loc.settings,
            services: await rows(
              db,
              user?.role === "admin"
                ? "SELECT * FROM services ORDER BY extra,price"
                : "SELECT * FROM services WHERE active=true ORDER BY extra,price",
            ),
            demo: config.demo,
            recoveryEnabled: !!config.sendReset,
            onlinePayments:
              onlineReady &&
              (!!config.payfastSandbox ||
                !!config.livePayments ||
                !!(config.yocoKey && config.yocoKey.startsWith("sk_test_"))),
            paymentProvider: payfastReady ? "PayFast" : yocoReady ? "Yoco" : "",
            paymentTest: payfastReady
              ? !!config.payfastSandbox
              : config.yocoKey?.startsWith("sk_test_") || false,
            user,
          };
        }
        if (path === "/queue-estimate" && req.method === "GET") {
          const loc = await location(db);
          const active = await rows(
            db,
            "SELECT bay,end_at,duration,status FROM bookings WHERE location_id=$1 AND status IN ('Checked in','Washing','Quality check') ORDER BY end_at",
            [loc.id],
          );
          const loads = Array.from({ length: loc.settings.capacity }, () => 0);
          for (const wash of active) {
            const bay = Math.max(0, Math.min(loads.length - 1, wash.bay - 1));
            loads[bay] += Math.max(
              5,
              Math.ceil((+new Date(wash.end_at) - Date.now()) / 60000),
            );
          }
          const hour = Number(
            new Intl.DateTimeFormat("en-ZA", {
              timeZone: "Africa/Johannesburg",
              hour: "2-digit",
              hourCycle: "h23",
            }).format(new Date()),
          );
          const date = businessDate(Date.now());
          return {
            waiting: active.length,
            minutes: Math.min(...loads),
            open:
              hour >= loc.settings.open &&
              hour < loc.settings.close &&
              !loc.settings.closedDates.includes(date),
            updatedAt: new Date().toISOString(),
          };
        }
        if (path === "/quote" && req.method === "POST") {
          const x = await quote(db, b, user);
          return { total: x.total, duration: x.duration, discount: x.discount };
        }
        if (path === "/availability" && req.method === "POST") {
          const quoteData = await quote(db, b, user);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date || ""))
            fail(400, "Select a date.");
          return db.transaction(async (q) => {
            await location(q, true);
            await expire(q);
            const slots = [];
            for (
              let m = quoteData.settings.open * 60;
              m < quoteData.settings.close * 60;
              m += 15
            ) {
              const time = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
              try {
                await reserve(
                  q,
                  `${b.date}T${time}:00+02:00`,
                  quoteData.duration,
                  quoteData.settings,
                  b.exclude || "",
                );
                slots.push(time);
              } catch (e) {
                if (!(e instanceof Failure)) throw e;
              }
            }
            return { slots };
          });
        }
        if (path === "/auth/demo" && req.method === "POST") {
          if (!config.demo) fail(403, "Demo access is disabled.");
          if (!["customer", "staff", "admin", "other"].includes(b.role))
            fail(400, "Invalid role.");
          user = await one(
            db,
            "SELECT id,name,email,role,location_id FROM profiles WHERE id=$1",
            ["demo-" + b.role],
          );
          return session(user);
        }
        if (
          (path === "/auth/login" || path === "/auth/signup") &&
          req.method === "POST"
        ) {
          const email = text(b.email, 254).toLowerCase();
          if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
            fail(400, "Enter a valid email address.");
          const password = passwordInput(b.password);
          const window = await one(
            db,
            "INSERT INTO rate_limits VALUES($1,1,now()) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN rate_limits.window_at<now()-interval '15 minutes' THEN 1 ELSE rate_limits.count+1 END,window_at=CASE WHEN rate_limits.window_at<now()-interval '15 minutes' THEN now() ELSE rate_limits.window_at END RETURNING count",
            ["login:" + hash(email)],
          );
          if (window.count > 15)
            fail(429, "Too many attempts. Please try again in 15 minutes.");
          if (path.endsWith("signup")) {
            if (password.length < 12)
              fail(400, "Use at least 12 characters for your password.");
            try {
              user = await one(
                db,
                "INSERT INTO profiles(id,location_id,email,name,role,password_hash) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,name,email,role,location_id",
                [
                  id(),
                  "main",
                  email,
                  text(b.name, 80),
                  "customer",
                  await passwordHash(password),
                ],
              );
            } catch {
              fail(409, "Unable to create that account. Try signing in.");
            }
          } else {
            const p = await one(db, "SELECT * FROM profiles WHERE email=$1", [
              email,
            ]);
            const [salt, digest] = (
              p?.password_hash ||
              "placeholder:" + Buffer.alloc(64).toString("hex")
            ).split(":");
            const calculated = await derive(password, salt);
            if (
              !p?.password_hash ||
              !/^[a-f0-9]{128}$/.test(digest || "") ||
              !timingSafeEqual(calculated, Buffer.from(digest, "hex"))
            )
              fail(401, "Email or password is incorrect.");
            user = p;
          }
          return session(user);
        }
        if (path === "/auth/forgot" && req.method === "POST") {
          if (!config.sendReset)
            fail(
              503,
              "Password recovery is unavailable. Please contact the business.",
            );
          const email = text(b.email, 254).toLowerCase();
          await throttle(db, "reset-request:" + hash(email), 3);
          const profile = await one(
            db,
            "SELECT id FROM profiles WHERE email=$1 AND password_hash IS NOT NULL",
            [email],
          );
          if (profile) {
            const token = randomBytes(32).toString("hex");
            await db.query(
              "DELETE FROM password_resets WHERE expires_at < now() OR user_id=$1",
              [profile.id],
            );
            await db.query(
              "INSERT INTO password_resets(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '20 minutes')",
              [hash(token), profile.id],
            );
            try {
              await config.sendReset!(email, token);
            } catch {
              await db.query(
                "DELETE FROM password_resets WHERE token_hash=$1",
                [hash(token)],
              );
              console.error("Recovery email delivery failed");
            }
          }
          return {
            ok: true,
            message:
              "If this email has an account, a reset link will arrive shortly. Check spam too.",
          };
        }
        if (path === "/auth/reset" && req.method === "POST") {
          const token = text(b.token, 64);
          if (!/^[a-f0-9]{64}$/.test(token))
            fail(400, "This reset link is invalid or expired.");
          await throttle(db, "reset-token:" + hash(token), 5);
          const password = passwordInput(b.password, 12);
          const digest = await passwordHash(password);
          await db.transaction(async (q) => {
            const reset = await one(
              q,
              "DELETE FROM password_resets WHERE token_hash=$1 AND expires_at>now() RETURNING user_id",
              [hash(token)],
            );
            if (!reset)
              fail(
                400,
                "This reset link is invalid or expired. Request another.",
              );
            await q.query("UPDATE profiles SET password_hash=$1 WHERE id=$2", [
              digest,
              reset.user_id,
            ]);
            await q.query("DELETE FROM sessions WHERE user_id=$1", [
              reset.user_id,
            ]);
            await q.query("DELETE FROM password_resets WHERE user_id=$1", [
              reset.user_id,
            ]);
          });
          responseHeaders["Set-Cookie"] =
            "ef_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0";
          return { ok: true };
        }
        if (path === "/auth/logout" && req.method === "POST") {
          if (cookie)
            await db.query("DELETE FROM sessions WHERE token_hash=$1", [
              hash(cookie),
            ]);
          responseHeaders["Set-Cookie"] =
            "ef_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0";
          return { ok: true };
        }
        if (path === "/webhook/yoco" && req.method === "POST") {
          if (!config.webhookSecret) fail(503, "Payments are not configured.");
          let ev: any;
          try {
            ev = verifyWebhook(raw, req.headers, config.webhookSecret!);
          } catch {
            fail(401, "Invalid webhook signature");
          }
          return db.transaction(async (q) => {
            await location(q, true);
            if (
              await one(q, "SELECT id FROM webhook_events WHERE id=$1", [ev.id])
            )
              return { duplicate: true };
            if (
              ![
                "payment.succeeded",
                "payment.failed",
                "refund.succeeded",
                "refund.failed",
              ].includes(ev.type)
            )
              return { ignored: true };
            const payload = ev.payload;
            const expectedMode = config.yocoKey?.startsWith("sk_test_")
              ? "test"
              : "live";
            if (payload.mode !== expectedMode)
              fail(400, "Payment mode mismatch");
            if (
              ev.type === "payment.succeeded" &&
              payload.status !== "succeeded"
            )
              fail(400, "Invalid payment status");
            const payment = await one(
              q,
              "SELECT * FROM payments WHERE provider_ref=$1",
              [payload.metadata?.checkoutId],
            );
            if (!payment) fail(409, "Checkout not reconciled yet");
            if (payload.amount !== payment.amount || payload.currency !== "ZAR")
              fail(400, "Payment amount mismatch");
            await q.query("INSERT INTO webhook_events VALUES($1,$2,now())", [
              ev.id,
              ev.type,
            ]);
            if (ev.type.startsWith("refund.")) {
              const refund = await one(
                q,
                "SELECT * FROM refunds WHERE payment_id=$1 ORDER BY created_at DESC LIMIT 1",
                [payment.id],
              );
              if (!refund) fail(409, "Refund needs reconciliation");
              if (refund.status === "completed") return { duplicate: true };
              if (payload.amount !== refund.amount)
                fail(400, "Refund amount mismatch");
              if (ev.type === "refund.succeeded") {
                if (payload.status !== "succeeded")
                  fail(400, "Invalid refund status");
                await completeRefund(q, refund, payment.booking_id, payload.id);
              } else
                await q.query(
                  "UPDATE refunds SET status='failed' WHERE id=$1",
                  [refund.id],
                );
              return { ok: true };
            }
            if (ev.type === "payment.succeeded") await paid(q, payment);
            else
              await q.query(
                "UPDATE payments SET status='failed' WHERE id=$1 AND status<>'paid'",
                [payment.id],
              );
            return { ok: true };
          });
        }
        if (path === "/webhook/payfast" && req.method === "POST") {
          if (!config.payfastMerchantId || !config.payfastPassphrase)
            fail(503, "PayFast notifications are not configured.");
          let fields: Record<string, string>;
          try {
            fields = parsePayFastNotification(raw);
          } catch {
            fail(400, "Invalid PayFast notification.");
          }
          if (!verifyPayFastSignature(fields!, config.payfastPassphrase!))
            fail(401, "Invalid PayFast signature.");
          if (!isPayFastSourceIp(clientIp))
            fail(401, "PayFast notification source is not trusted.");
          if (fields!.merchant_id !== config.payfastMerchantId)
            fail(400, "PayFast merchant mismatch.");
          if (!(await validatePayFastNotification(fields!, !!config.payfastSandbox)))
            fail(400, "PayFast could not validate this notification.");
          if (fields!.payment_status !== "COMPLETE")
            return { ignored: true };
          const bookingId = fields!.m_payment_id,
            paymentId = fields!.pf_payment_id;
          if (!bookingId || !paymentId || !/^\d+(?:\.\d{1,2})?$/.test(fields!.amount_gross || ""))
            fail(400, "Incomplete PayFast notification.");
          return db.transaction(async (q) => {
            const loc = await location(q, true);
            const eventId = `payfast:${paymentId}`;
            if (await one(q, "SELECT id FROM webhook_events WHERE id=$1", [eventId]))
              return { duplicate: true };
            const payment = await one(
              q,
              "SELECT p.*,b.total,b.location_id FROM payments p JOIN bookings b ON b.id=p.booking_id WHERE p.booking_id=$1 AND p.provider='payfast' AND b.location_id=$2 ORDER BY p.created_at DESC LIMIT 1 FOR UPDATE",
              [bookingId, loc.id],
            );
            if (!payment) fail(404, "PayFast booking was not found.");
            if (Math.round(Number(fields!.amount_gross) * 100) !== payment.amount || payment.amount !== payment.total)
              fail(400, "PayFast amount mismatch.");
            await q.query("INSERT INTO webhook_events VALUES($1,$2,now())", [eventId, "payfast.payment_complete"]);
            if (payment.status === "paid") return { duplicate: true };
            await q.query("UPDATE payments SET provider_ref=$1 WHERE id=$2", [paymentId, payment.id]);
            await paid(q, { ...payment, provider_ref: paymentId, status: "pending" });
            return { ok: true };
          });
        }
        requireRole(user, "customer", "staff", "admin");
        if (path === "/referral" && req.method === "POST") {
          if (user.role !== "customer") fail(403, "Customer accounts only.");
          return db.transaction(async (q) => {
            await location(q, true);
            const code = String(b.code || "").trim();
            const friend = await one(
              q,
              "SELECT id FROM profiles WHERE id=$1 AND role='customer' AND location_id=$2",
              [code, user.location_id],
            );
            if (!friend || friend.id === user.id)
              fail(400, "Enter a valid friend's code.");
            if (
              await one(q, "SELECT id FROM bookings WHERE user_id=$1 LIMIT 1", [
                user.id,
              ])
            )
              fail(409, "Add a referral before your first booking.");
            if (
              await one(
                q,
                "SELECT referred_id FROM referrals WHERE referred_id=$1",
                [user.id],
              )
            )
              fail(409, "A referral is already linked.");
            if (
              await one(
                q,
                "SELECT referred_id FROM referrals WHERE referred_id=$1 AND referrer_id=$2",
                [friend.id, user.id],
              )
            )
              fail(409, "Mutual referrals are not eligible.");
            await q.query(
              "INSERT INTO referrals(referred_id,referrer_id) VALUES($1,$2)",
              [user.id, friend.id],
            );
            return { ok: true };
          });
        }
        if (path === "/booking/photos" && req.method === "GET") {
          const booking = await accessible(db, url.searchParams.get("id"));
          return {
            photos: await rows(
              db,
              "SELECT id,stage,image,created_at FROM wash_photos WHERE booking_id=$1 ORDER BY stage DESC",
              [booking.id],
            ),
          };
        }
        if (path === "/booking/photo" && req.method === "POST") {
          if (!["staff", "admin"].includes(user.role))
            fail(403, "Only the wash team can upload photos.");
          return db.transaction(async (q) => {
            await location(q, true);
            const booking = await accessible(q, b.id);
            if (
              !["before", "after"].includes(b.stage) ||
              typeof b.image !== "string" ||
              !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(b.image)
            )
              fail(400, "A JPEG wash photo is required.");
            const bytes = Buffer.from(b.image.split(",")[1], "base64");
            if (
              bytes.length > 350000 ||
              bytes[0] !== 255 ||
              bytes[1] !== 216 ||
              bytes[bytes.length - 2] !== 255 ||
              bytes[bytes.length - 1] !== 217
            )
              fail(400, "Invalid JPEG or photo exceeds 350 KB.");
            await q.query(
              "INSERT INTO wash_photos(id,booking_id,stage,image) VALUES($1,$2,$3,$4) ON CONFLICT(booking_id,stage) DO UPDATE SET image=excluded.image,created_at=now()",
              [id(), booking.id, b.stage, b.image],
            );
            await stamp(q, user, "booking.photo", booking.id, {
              stage: b.stage,
            });
            return { ok: true };
          });
        }
        if (path === "/state" && req.method === "GET") {
          await db.transaction(async (q) => {
            await location(q, true);
            await expire(q);
          });
          await db.query(
            "INSERT INTO notifications(id,user_id,booking_id,message) SELECT 'reminder-'||id||'-'||extract(epoch from start_at)::text,user_id,id,'Reminder: your wash is scheduled for '||to_char(start_at AT TIME ZONE 'Africa/Johannesburg','DD Mon HH24:MI')||' SAST.' FROM bookings WHERE user_id=$1 AND status='Booked' AND hold_until IS NULL AND start_at>now() AND start_at<now()+interval '24 hours' ON CONFLICT(id) DO NOTHING",
            [user.id],
          );
          const own = user.role === "customer";
          const bookings = await rows(
            db,
            `SELECT b.*,p.name AS customer_name,CASE WHEN $${own ? 3 : 2}='admin' THEN sp.name ELSE NULL END AS assigned_name,r.rating FROM bookings b JOIN profiles p ON p.id=b.user_id LEFT JOIN profiles sp ON sp.id=b.assigned_to LEFT JOIN reviews r ON r.booking_id=b.id WHERE b.location_id=$1 ${own ? "AND b.user_id=$2" : user.role === "staff" ? "AND b.start_at >= (now() AT TIME ZONE 'Africa/Johannesburg')::date AT TIME ZONE 'Africa/Johannesburg' AND b.start_at < ((now() AT TIME ZONE 'Africa/Johannesburg')::date+1) AT TIME ZONE 'Africa/Johannesburg'" : ""} ORDER BY b.start_at DESC`,
            own ? [user.location_id, user.id, user.role] : [user.location_id, user.role],
          );
          if (user.role === "staff")
            for (const item of bookings) {
              delete item.total;
              delete item.payment_status;
              delete item.request_hash;
              delete item.idempotency_key;
            }
          const data: any = {
            user,
            vouchers: await rows(
              db,
              "SELECT v.code,p.discount FROM referral_vouchers v JOIN promotions p ON p.code=v.code WHERE v.user_id=$1 AND p.active=true AND NOT EXISTS(SELECT 1 FROM redemptions r WHERE r.code=v.code AND r.user_id=$1)",
              [user.id],
            ),
            referral: await one(
              db,
              "SELECT referrer_id FROM referrals WHERE referred_id=$1",
              [user.id],
            ),
            bookings,
            vehicles: await rows(
              db,
              "SELECT * FROM vehicles WHERE user_id=$1",
              [user.id],
            ),
            notifications: await rows(
              db,
              "SELECT * FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 30",
              [user.id],
            ),
            balance: (
              await one(
                db,
                "SELECT coalesce(sum(stamps),0)::integer AS n FROM loyalty_transactions WHERE user_id=$1",
                [user.id],
              )
            ).n,
            staff: await rows(
              db,
              "SELECT id,name,role FROM profiles WHERE location_id=$1 AND role IN ('staff','admin')",
              [user.location_id],
            ),
          };
          if (user.role === "customer") {
            data.waitlist = await rows(
              db,
              "SELECT w.*,s.name AS service_name FROM waitlist_entries w JOIN services s ON s.id=w.service_id WHERE w.user_id=$1 ORDER BY w.created_at DESC LIMIT 20",
              [user.id],
            );
            data.privacyRequests = await rows(
              db,
              "SELECT id,kind,details,status,resolution,created_at,updated_at FROM privacy_requests WHERE user_id=$1 ORDER BY created_at DESC LIMIT 10",
              [user.id],
            );
          }
          if (user.role === "staff") {
            data.champion = await one(
              db,
              "SELECT count(*) FILTER (WHERE b.status='Completed' AND b.payment_status='paid')::int AS washes, coalesce(avg(r.rating) FILTER (WHERE b.status='Completed' AND b.payment_status='paid'),0)::numeric(4,2) AS average_rating, count(r.rating) FILTER (WHERE b.status='Completed' AND b.payment_status='paid')::int AS ratings FROM bookings b LEFT JOIN reviews r ON r.booking_id=b.id WHERE b.assigned_to=$1 AND b.start_at >= timestamptz '2026-11-01 00:00:00 Africa/Johannesburg' AND b.start_at < timestamptz '2026-12-01 00:00:00 Africa/Johannesburg'",
              [user.id],
            );
            const top = await one(db,"SELECT greatest(1,count(*)::int) AS washes FROM bookings WHERE status='Completed' AND payment_status='paid' AND start_at >= timestamptz '2026-11-01 00:00:00 Africa/Johannesburg' AND start_at < timestamptz '2026-12-01 00:00:00 Africa/Johannesburg' GROUP BY assigned_to ORDER BY count(*) DESC LIMIT 1");
            data.champion.score = Math.round(((Number(data.champion.average_rating) / 5) * 60 + (data.champion.washes / Math.max(1, Number(top?.washes || 1))) * 40) * 10) / 10;
          }
          if (user.role === "admin") {
            data.payments = await rows(
              db,
              "SELECT p.*,b.reference FROM payments p JOIN bookings b ON b.id=p.booking_id ORDER BY created_at DESC",
            );
            data.refunds = await rows(
              db,
              "SELECT * FROM refunds ORDER BY created_at DESC",
            );
            data.audit = await rows(
              db,
              "SELECT a.*,p.name AS actor FROM audit_events a JOIN profiles p ON p.id=a.actor_id ORDER BY a.created_at DESC LIMIT 50",
            );
            data.customers = await rows(
              db,
              "SELECT id,name,email,role FROM profiles WHERE location_id=$1",
              [user.location_id],
            );
            data.promotions = await rows(db, "SELECT * FROM promotions");
            data.waitlist = await rows(db,"SELECT w.*,p.name AS customer_name,p.phone,s.name AS service_name FROM waitlist_entries w JOIN profiles p ON p.id=w.user_id JOIN services s ON s.id=w.service_id WHERE w.location_id=$1 AND w.status IN ('waiting','offered') ORDER BY w.preferred_date,w.created_at",[user.location_id]);
            data.privacyRequests = await rows(db,"SELECT r.*,p.name AS customer_name,p.email FROM privacy_requests r JOIN profiles p ON p.id=r.user_id WHERE p.location_id=$1 AND r.status IN ('open','in_review') ORDER BY r.created_at",[user.location_id]);
          }
          return data;
        }
        if (path === "/vehicles" && req.method === "POST") {
          const vid = id();
          await db.query("INSERT INTO vehicles VALUES($1,$2,$3,$4,$5,$6,$7)", [
            vid,
            user.id,
            text(b.make, 60),
            text(b.model, 60),
            text(b.colour, 30),
            text(b.registration, 20).toUpperCase(),
            ["standard", "suv"].includes(b.category)
              ? b.category
              : fail(400, "Choose a vehicle category."),
          ]);
          return { id: vid };
        }
        if (path === "/vehicle/update" && req.method === "POST") {
          const changed = await one(
            db,
            "UPDATE vehicles SET make=$1,model=$2,colour=$3,registration=$4,category=$5 WHERE id=$6 AND user_id=$7 RETURNING id",
            [
              text(b.make, 60),
              text(b.model, 60),
              text(b.colour, 30),
              text(b.registration, 20).toUpperCase(),
              ["standard", "suv"].includes(b.category)
                ? b.category
                : fail(400, "Choose a vehicle category."),
              b.id,
              user.id,
            ],
          );
          if (!changed) fail(404, "Vehicle not found.");
          return changed;
        }
        if (path === "/profile" && req.method === "POST") {
          requireRole(user,"customer","staff","admin");
          const phone = b.phone ? text(b.phone, 30).replace(/[\s()\-]/g, "") : null;
          if (phone && !/^\+?[0-9]{9,15}$/.test(phone)) fail(400,"Enter a valid mobile number, including country code if needed.");
          if (b.whatsappServiceUpdates === true && !phone) fail(400,"Add a mobile number before opting into WhatsApp service updates.");
          await db.query(
            "UPDATE profiles SET name=$1,marketing_consent=$2,phone=$3,whatsapp_service_updates=$4 WHERE id=$5",
            [text(b.name, 80), b.marketingConsent === true, phone, b.whatsappServiceUpdates === true, user.id],
          );
          return { ok: true };
        }
        if (path === "/waitlist" && req.method === "POST") {
          requireRole(user, "customer");
          const date = text(b.date, 10), serviceId = text(b.serviceId, 100);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < businessDate() || date > businessDate(Date.now()+30*86400000)) fail(400,"Choose a date within the next 30 days.");
          const service = await one(db,"SELECT id FROM services WHERE id=$1 AND location_id=$2 AND active=true AND extra=false",[serviceId,user.location_id]);
          if (!service) fail(400,"Choose an available wash service.");
          const entry = await one(db,"INSERT INTO waitlist_entries(id,location_id,user_id,service_id,preferred_date) VALUES($1,$2,$3,$4,$5) ON CONFLICT(user_id,preferred_date,service_id) DO UPDATE SET status='waiting',updated_at=now() WHERE waitlist_entries.status IN ('cancelled','expired') RETURNING id",[id(),user.location_id,user.id,serviceId,date]);
          if (!entry) fail(409,"You are already on the waitlist for that wash and date.");
          await stamp(db,user,"waitlist.join",entry.id,{date,serviceId});
          return {ok:true};
        }
        if (path === "/waitlist/cancel" && req.method === "POST") {
          requireRole(user,"customer");
          const changed=await one(db,"UPDATE waitlist_entries SET status='cancelled',updated_at=now() WHERE id=$1 AND user_id=$2 AND status IN ('waiting','offered') RETURNING id",[text(b.id,100),user.id]);
          if(!changed) fail(404,"Active waitlist entry not found.");
          await stamp(db,user,"waitlist.cancel",changed.id);
          return {ok:true};
        }
        if (path === "/waitlist/offer" && req.method === "POST") {
          requireRole(user,"admin");
          const rawSlot=text(b.startAt,40);
          if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(rawSlot)) fail(400,"Choose a valid slot time.");
          const offeredAt=new Date(`${rawSlot}:00+02:00`);
          if(!Number.isFinite(+offeredAt)||+offeredAt<Date.now()||+offeredAt>Date.now()+30*86400000) fail(400,"Choose an available future time within 30 days.");
          const row=await one(db,"UPDATE waitlist_entries SET status='offered',offered_start_at=$1,offered_expires_at=now()+interval '30 minutes',updated_at=now() WHERE id=$2 AND location_id=$3 AND status='waiting' RETURNING id,user_id,preferred_date",[offeredAt,text(b.id,100),user.location_id]);
          if(!row) fail(409,"That waitlist entry is no longer waiting.");
          await db.query("INSERT INTO notifications(id,user_id,message) VALUES($1,$2,$3)",[id(),row.user_id,`A wash slot is available for ${new Intl.DateTimeFormat('en-ZA',{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Johannesburg'}).format(offeredAt)}. Sign in to confirm your booking.`]);
          await stamp(db,user,"waitlist.offer",row.id,{offeredAt:offeredAt.toISOString()});
          return {ok:true};
        }
        if (path === "/privacy-request" && req.method === "POST") {
          requireRole(user,"customer");
          if(!["access","correction","deletion"].includes(b.kind)) fail(400,"Choose a valid privacy request.");
          const details=typeof b.details === "string" ? b.details.trim().slice(0,1000) : "";
          if(details.length<8) fail(400,"Add a short description so the team can handle your request.");
          const request=await one(db,"INSERT INTO privacy_requests(id,user_id,kind,details) VALUES($1,$2,$3,$4) RETURNING id",[id(),user.id,b.kind,details]);
          await stamp(db,user,"privacy.request",request.id,{kind:b.kind});
          return {ok:true};
        }
        if (path === "/privacy-request/review" && req.method === "POST") {
          requireRole(user,"admin");
          if(!["in_review","completed","declined"].includes(b.status)) fail(400,"Choose a valid request status.");
          const request=await one(db,"UPDATE privacy_requests r SET status=$1,resolution=$2,updated_at=now() FROM profiles p WHERE r.id=$3 AND r.user_id=p.id AND p.location_id=$4 RETURNING r.id,r.user_id",[b.status,typeof b.resolution==="string"?b.resolution.trim().slice(0,1000):null,text(b.id,100),user.location_id]);
          if(!request) fail(404,"Open privacy request not found.");
          await db.query("INSERT INTO notifications(id,user_id,message) VALUES($1,$2,$3)",[id(),request.user_id,`Your privacy request has been updated: ${b.status.replace("_"," ")}.`]);
          await stamp(db,user,"privacy.review",request.id,{status:b.status});
          return {ok:true};
        }
        if (path === "/notifications/read" && req.method === "POST") {
          await db.query(
            "UPDATE notifications SET read=true WHERE user_id=$1",
            [user.id],
          );
          return { ok: true };
        }
        if (path === "/bookings" && req.method === "POST") {
          return db.transaction(async (q) => {
            const loc = await location(q, true);
            await expire(q);
            const key = text(b.key, 100),
              requestHash = hash(JSON.stringify({ ...b, key: undefined }));
            const existing = await one(
              q,
              "SELECT * FROM bookings WHERE created_by=$1 AND idempotency_key=$2",
              [user.id, key],
            );
            if (existing) {
              if (existing.request_hash !== requestHash)
                fail(
                  409,
                  "This booking request changed. Please start a fresh booking.",
                );
              return existing;
            }
            if (user.role === "customer") {
              const pending = await one(
                q,
                "SELECT count(*)::int AS count FROM bookings WHERE user_id=$1 AND start_at>now() AND status='Booked'",
                [user.id],
              );
              if (pending.count >= 5)
                fail(
                  409,
                  "You already have five upcoming washes. Manage these bookings or contact the wash for a fleet booking.",
                );
            }
            if (b.walkin && b.reward)
              fail(
                400,
                "Customers must redeem rewards through their own account.",
              );
            let vehicle = await one(
              q,
              "SELECT * FROM vehicles WHERE id=$1 AND user_id=$2",
              [b.vehicleId, user.id],
            );
            if (b.walkin) {
              requireRole(user, "staff", "admin");
              const uid = id(),
                vid = id();
              await q.query(
                "INSERT INTO profiles(id,location_id,email,name,role) VALUES($1,$2,$3,$4,$5)",
                [
                  uid,
                  user.location_id,
                  uid + "@walkin.invalid",
                  text(b.customerName, 80),
                  "customer",
                ],
              );
              await q.query(
                "INSERT INTO vehicles VALUES($1,$2,$3,$4,$5,$6,$7)",
                [
                  vid,
                  uid,
                  text(b.make, 60),
                  text(b.model, 60),
                  text(b.colour, 30),
                  text(b.registration, 20).toUpperCase(),
                  b.category,
                ],
              );
              vehicle = await one(q, "SELECT * FROM vehicles WHERE id=$1", [
                vid,
              ]);
            }
            if (!vehicle) fail(403, "Choose one of your vehicles.");
            const price = await quote(
              q,
              { ...b, category: vehicle.category },
              user,
            );
            const override = b.override === true;
            if (override) {
              requireRole(user, "admin");
              text(b.overrideReason, 250);
            }
            const slot = await reserve(
              q,
              b.start,
              price.duration,
              loc.settings,
              "",
              override,
            );
            if (!["arrival", "online", "demo"].includes(b.method))
              fail(400, "Choose a payment method.");
            if (b.method === "demo" && !config.demo)
              fail(403, "Demo payments are disabled.");
            if (b.method === "arrival" && !loc.settings.payOnArrival)
              fail(400, "Pay at the wash is disabled.");
            if (b.method === "online" && !onlinePaymentEnabled(config))
              fail(503, "Online payments are not enabled.");
            const bid = id(),
              ref = "EF-" + randomBytes(4).toString("hex").toUpperCase(),
              hold =
                b.method === "online"
                  ? new Date(Date.now() + 10 * 60000)
                  : null;
            const booking = await one(
              q,
              `INSERT INTO bookings(id,reference,location_id,user_id,vehicle_id,service_id,service_name,vehicle_label,start_at,end_at,status,total,duration,bay,idempotency_key,request_hash,source,override_reason,hold_until,payment_status,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'Booked',$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING *`,
              [
                bid,
                ref,
                user.location_id,
                vehicle.user_id,
                vehicle.id,
                price.service.id,
                price.service.name,
                `${vehicle.make} ${vehicle.model} · ${vehicle.registration}`,
                slot.start,
                slot.end,
                price.total,
                price.duration,
                slot.bay,
                key,
                requestHash,
                b.walkin ? "walk-in" : "online",
                override ? b.overrideReason : null,
                hold,
                price.total === 0 ? "paid" : "unpaid",
                user.id,
              ],
            );
            for (const item of [price.service, ...price.extras])
              await q.query(
                "INSERT INTO booking_items VALUES($1,$2,$3,$4,$5,$6)",
                [id(), bid, item.id, item.name, item.price, item.duration],
              );
            if (vehicle.category === "suv")
              await q.query(
                "INSERT INTO booking_items VALUES($1,$2,NULL,$3,$4,0)",
                [
                  id(),
                  bid,
                  "SUV / bakkie surcharge",
                  loc.settings.suvSurcharge,
                ],
              );
            if (price.discount)
              await q.query(
                "INSERT INTO booking_items VALUES($1,$2,NULL,$3,$4,0)",
                [
                  id(),
                  bid,
                  b.reward ? "Loyalty reward" : "Promotion",
                  -price.discount,
                ],
              );
            if (b.promo)
              await q.query("INSERT INTO redemptions VALUES($1,$2,$3,$4)", [
                id(),
                user.id,
                String(b.promo).toUpperCase(),
                bid,
              ]);
            if (b.reward)
              await q.query(
                "INSERT INTO loyalty_transactions VALUES($1,$2,$3,'redeem',$4,now())",
                [id(), user.id, bid, -loc.settings.loyaltyTarget],
              );
            await q.query(
              "INSERT INTO status_events(id,booking_id,actor_id,status) VALUES($1,$2,$3,$4)",
              [id(), bid, user.id, "Booked"],
            );
            await notify(
              q,
              booking,
              hold
                ? "Your slot is held for 10 minutes while you pay."
                : `${ref} is booked. We look forward to seeing you.`,
            );
            await stamp(q, user, "booking.created", bid, {
              overrideReason: b.overrideReason || null,
            });
            return booking;
          });
        }
        if (path === "/booking" && req.method === "GET") {
          const booking = await accessible(db, url.searchParams.get("id"));
          if (user.role === "staff")
            return {
              reference: booking.reference,
              service_name: booking.service_name,
              vehicle_label: booking.vehicle_label,
              start_at: booking.start_at,
              status: booking.status,
              items: [],
              events: await rows(
                db,
                "SELECT status,created_at FROM status_events WHERE booking_id=$1 ORDER BY created_at",
                [booking.id],
              ),
            };
          return {
            ...booking,
            items: await rows(
              db,
              "SELECT * FROM booking_items WHERE booking_id=$1",
              [booking.id],
            ),
            events: await rows(
              db,
              "SELECT status,created_at FROM status_events WHERE booking_id=$1 ORDER BY created_at",
              [booking.id],
            ),
          };
        }
        if (path === "/booking/action" && req.method === "POST") {
          return db.transaction(async (q) => {
            await location(q, true);
            await expire(q);
            let booking = await accessible(q, b.id);
            if (
              user.role === "staff" &&
              !["status", "assign"].includes(b.action)
            )
              fail(403, "Staff can update wash progress and assignments only.");
            if (b.action === "cancel") {
              if (
                user.role === "customer" &&
                (booking.status !== "Booked" ||
                  +new Date(booking.start_at) - Date.now() <
                    (await location(q)).settings.cancelHours * 3600000)
              )
                fail(
                  409,
                  "The cancellation window has closed. Contact the wash.",
                );
              if (["Completed", "Cancelled"].includes(booking.status))
                fail(409, "This booking cannot be cancelled.");
              await q.query(
                "UPDATE bookings SET status='Cancelled' WHERE id=$1",
                [b.id],
              );
              if (booking.payment_status === "paid" && booking.total > 0)
                await requestRefund(q, booking, "Cancelled booking");
              await q.query(
                "INSERT INTO loyalty_transactions(id,user_id,booking_id,kind,stamps) SELECT $1,user_id,booking_id,'restore',-stamps FROM loyalty_transactions WHERE booking_id=$2 AND kind='redeem' ON CONFLICT(booking_id,kind) DO NOTHING",
                [id(), b.id],
              );
            } else if (b.action === "reschedule") {
              if (booking.status !== "Booked")
                fail(409, "Only booked washes can be rescheduled.");
              const loc = await location(q);
              if (
                user.role === "customer" &&
                +new Date(booking.start_at) - Date.now() <
                  loc.settings.cancelHours * 3600000
              )
                fail(409, "The rescheduling window has closed.");
              const slot = await reserve(
                q,
                b.start,
                booking.duration,
                loc.settings,
                booking.id,
              );
              await q.query(
                "UPDATE bookings SET start_at=$1,end_at=$2,bay=$3 WHERE id=$4",
                [slot.start, slot.end, slot.bay, booking.id],
              );
            } else if (b.action === "status") {
              requireRole(user, "staff", "admin");
              const next = b.status;
              if (
                !states.includes(booking.status) ||
                typeof next !== "string" ||
                (next !== "No-show" &&
                  states[states.indexOf(booking.status) + 1] !== next)
              )
                fail(409, "That status change is not allowed.");
              if (
                next === "No-show" &&
                (booking.status !== "Booked" ||
                  +new Date(booking.start_at) > Date.now())
              )
                fail(409, "Only a missed appointment can be a no-show.");
              await q.query("UPDATE bookings SET status=$1 WHERE id=$2", [
                next,
                b.id,
              ]);
              await q.query(
                "INSERT INTO status_events(id,booking_id,actor_id,status) VALUES($1,$2,$3,$4)",
                [id(), b.id, user.id, next],
              );
              booking = { ...booking, status: next };
              await earned(q, booking);
              if (next === "Ready")
                await notify(
                  q,
                  booking,
                  "Your vehicle is ready. See you at collection.",
                );
            } else if (b.action === "assign") {
              requireRole(user, "staff", "admin");
              if (
                !(await one(
                  q,
                  "SELECT id FROM profiles WHERE id=$1 AND location_id=$2 AND role IN ('staff','admin')",
                  [b.staffId, user.location_id],
                ))
              )
                fail(400, "Choose an available team member.");
              await q.query("UPDATE bookings SET assigned_to=$1 WHERE id=$2", [
                b.staffId,
                b.id,
              ]);
            } else fail(400, "Unknown action");
            await stamp(q, user, "booking." + b.action, b.id, {
              status: b.status || null,
              start: b.start || null,
            });
            await notify(
              q,
              booking,
              `${booking.reference}: ${b.action === "status" && b.status === "Ready" ? "Your car is ready for collection" : b.action === "reschedule" ? "appointment changed" : b.action === "cancel" ? "booking cancelled" : b.action === "status" ? b.status : "team member assigned"}.`,
            );
            return { ok: true };
          });
        }
        if (path === "/checkout" && req.method === "POST") {
          const booking = await accessible(db, b.id);
          if (booking.payment_status === "paid") return { paid: true };
          if (
            booking.status !== "Booked" ||
            !booking.hold_until ||
            +new Date(booking.hold_until) < Date.now()
          )
            fail(409, "The checkout hold expired. Please book a new slot.");
          if (!onlinePaymentEnabled(config))
            fail(503, "Online payment is not configured.");
          if (payfastConfigured(config)) {
            if (booking.total < 500)
              fail(400, "PayFast payments must be at least R5.00.");
            const checkout = createPayFastCheckout(
              {
                merchantId: config.payfastMerchantId!,
                merchantKey: config.payfastMerchantKey!,
                passphrase: config.payfastPassphrase!,
                sandbox: !!config.payfastSandbox,
              },
              booking,
              config.origin || url.origin,
            );
            await db.query(
              "INSERT INTO payments(id,booking_id,provider,provider_ref,amount,status,redirect_url) VALUES($1,$2,'payfast',$3,$4,'pending',$5) ON CONFLICT(provider_ref) DO NOTHING",
              [id(), booking.id, `payfast:${booking.id}`, booking.total, checkout.url],
            );
            return checkout;
          }
          const checkout = await createCheckout(
            config.yocoKey!,
            booking,
            config.origin || url.origin,
          );
          await db.query(
            "INSERT INTO payments(id,booking_id,provider,provider_ref,amount,status,redirect_url) VALUES($1,$2,'yoco',$3,$4,'pending',$5) ON CONFLICT(provider_ref) DO NOTHING",
            [
              id(),
              booking.id,
              checkout.id,
              booking.total,
              checkout.redirectUrl,
            ],
          );
          return { url: checkout.redirectUrl };
        }
        if (path === "/payment/record" && req.method === "POST") {
          return db.transaction(async (q) => {
            await location(q, true);
            const booking = await accessible(q, b.id);
            if (b.method === "demo") {
              if (!config.demo) fail(403, "Demo payments are disabled.");
            } else {
              requireRole(user, "admin");
              if (!["cash", "external-card"].includes(b.method))
                fail(400, "Choose a payment method.");
            }
            if (booking.payment_status === "paid") return { duplicate: true };
            if (["Cancelled", "Expired", "No-show"].includes(booking.status))
              fail(409, "This booking cannot accept a payment.");
            const payment = await one(
              q,
              "INSERT INTO payments(id,booking_id,provider,provider_ref,amount,status) VALUES($1,$2,$3,$4,$5,'pending') RETURNING *",
              [
                id(),
                booking.id,
                b.method,
                b.method + ":" + booking.id,
                booking.total,
              ],
            );
            await paid(q, payment);
            await stamp(q, user, "payment.recorded", booking.id, {
              method: b.method,
            });
            return { ok: true };
          });
        }
        if (path === "/refund" && req.method === "POST") {
          requireRole(user, "admin");
          return db.transaction(async (q) => {
            await location(q, true);
            const booking = await accessible(q, b.id);
            await requestRefund(q, booking, text(b.reason, 250));
            await stamp(q, user, "refund.requested", b.id);
            return { ok: true };
          });
        }
        if (path === "/refund/send" && req.method === "POST") {
          requireRole(user, "admin");
          if (
            !config.yocoKey ||
            (config.yocoKey.startsWith("sk_live_") && !config.livePayments)
          )
            fail(503, "Online payments are disabled.");
          const refund = await one(
            db,
            "SELECT r.*,p.provider_ref,p.provider FROM refunds r JOIN payments p ON p.id=r.payment_id JOIN bookings b ON b.id=p.booking_id WHERE r.id=$1 AND b.location_id=$2",
            [b.id, user.location_id],
          );
          if (!refund || refund.provider !== "yoco")
            fail(400, "Choose a Yoco refund request.");
          if (refund.status === "completed") return { duplicate: true };
          const result = await refundCheckout(config.yocoKey!, refund);
          await db.query(
            "UPDATE refunds SET external_ref=$1,status=CASE WHEN status='completed' THEN status ELSE 'requested' END WHERE id=$2",
            [result.refundId, refund.id],
          );
          await stamp(db, user, "refund.sent", refund.id);
          return { ok: true, pending: true };
        }
        if (path === "/refund/complete" && req.method === "POST") {
          requireRole(user, "admin");
          return db.transaction(async (q) => {
            await location(q, true);
            const refund = await one(
              q,
              "SELECT r.*,p.provider,p.booking_id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=$1",
              [b.id],
            );
            if (!refund) fail(404, "Refund not found");
            if (refund.status === "completed") return { duplicate: true };
            if (refund.provider === "yoco")
              fail(
                409,
                "Provider refunds must be reconciled with Yoco before completion; contact support.",
              );
            await completeRefund(
              q,
              refund,
              refund.booking_id,
              text(b.reference, 120),
            );
            await stamp(q, user, "refund.completed", b.id, {
              reference: b.reference,
            });
            return { ok: true };
          });
        }
        if (path === "/review" && req.method === "POST") {
          const booking = await accessible(db, b.id);
          if (booking.user_id !== user.id || booking.status !== "Completed")
            fail(403, "You can review only your completed washes.");
          await db.query(
            "INSERT INTO reviews(booking_id,user_id,rating,comment) VALUES($1,$2,$3,$4) ON CONFLICT(booking_id) DO UPDATE SET rating=excluded.rating,comment=excluded.comment",
            [
              b.id,
              user.id,
              number(b.rating, 1, 5),
              String(b.comment || "").slice(0, 500),
            ],
          );
          return { ok: true };
        }
        if (path === "/settings" && req.method === "POST") {
          requireRole(user, "admin");
          return db.transaction(async (q) => {
            const loc = await location(q, true);
            const s = {
              ...loc.settings,
              brand: text(b.brand, 80),
              open: number(b.open, 0, 23),
              close: number(b.close, 1, 24),
              capacity: number(b.capacity, 1, 12),
              buffer: number(b.buffer, 0, 60),
              cancelHours: number(b.cancelHours, 0, 48),
              loyaltyTarget: number(b.loyaltyTarget, 1, 20),
              suvSurcharge: number(b.suvSurcharge, 0, 100000),
              address: String(b.address || "").slice(0, 250),
              phone: String(b.phone || "")
                .replace(/[^\d]/g, "")
                .slice(0, 15),
              closedDates: Array.isArray(b.closedDates)
                ? b.closedDates
                    .filter(
                      (x: any) =>
                        typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x),
                    )
                    .slice(0, 365)
                : [],
              payOnArrival: b.payOnArrival === true,
            };
            if (s.open >= s.close)
              fail(400, "Closing time must be after opening time.");
            if (
              s.capacity < loc.settings.capacity &&
              (await one(
                q,
                "SELECT id FROM bookings WHERE bay>$1 AND end_at>now() AND status NOT IN ('Cancelled','Expired','No-show','Completed') LIMIT 1",
                [s.capacity],
              ))
            )
              fail(
                409,
                "Existing bookings use those bays. Reschedule them before reducing capacity.",
              );
            await q.query(
              "UPDATE locations SET settings=$1,name=$2 WHERE id=$3",
              [s, s.brand, user.location_id],
            );
            await stamp(q, user, "settings.updated", "main", s);
            return { ok: true };
          });
        }
        if (path === "/service" && req.method === "POST") {
          requireRole(user, "admin");
          await db.transaction(async (q) => {
            await location(q, true);
            const sid = b.id || id();
            await q.query(
              "INSERT INTO services(id,location_id,name,description,price,duration,active,extra) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,price=excluded.price,duration=excluded.duration,active=excluded.active",
              [
                sid,
                user.location_id,
                text(b.name, 80),
                text(b.description, 250),
                number(b.price, 0, 1000000),
                number(b.duration, 5, 480),
                b.active !== false,
                b.extra === true,
              ],
            );
            b.id = sid;
            await stamp(q, user, "service.updated", b.id, {
              price: b.price,
              duration: b.duration,
            });
          });
          return { ok: true };
        }
        if (path === "/promotion" && req.method === "POST") {
          requireRole(user, "admin");
          const code = text(b.code, 25).toUpperCase();
          if (!/^[A-Z0-9_-]+$/.test(code))
            fail(400, "Use letters, numbers and hyphens for the code.");
          await db.query(
            "INSERT INTO promotions VALUES($1,$2,$3) ON CONFLICT(code) DO UPDATE SET discount=excluded.discount,active=excluded.active",
            [code, number(b.discount, 1, 80), b.active === true],
          );
          await stamp(db, user, "promotion.updated", code);
          return { ok: true };
        }
        if (path === "/role" && req.method === "POST") {
          requireRole(user, "admin");
          if (b.id === user.id) fail(400, "You cannot change your own role.");
          if (!["customer", "staff", "admin"].includes(b.role))
            fail(400, "Invalid role.");
          await db.query(
            "UPDATE profiles SET role=$1 WHERE id=$2 AND location_id=$3",
            [b.role, b.id, user.location_id],
          );
          await db.query("DELETE FROM sessions WHERE user_id=$1", [b.id]);
          await stamp(db, user, "role.updated", b.id, { role: b.role });
          return { ok: true };
        }
        fail(404, "This action is not available.");
      })();
      return Response.json(result, { headers: responseHeaders });
      async function session(p: any) {
        if (cookie)
          await db.query("DELETE FROM sessions WHERE token_hash=$1", [
            hash(cookie),
          ]);
        const token = randomBytes(32).toString("hex");
        await db.query(
          "INSERT INTO sessions VALUES($1,$2,now()+interval '7 days')",
          [hash(token), p.id],
        );
        responseHeaders["Set-Cookie"] =
          `ef_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800${config.production || url.protocol === "https:" ? "; Secure" : ""}`;
        return {
          user: { id: p.id, name: p.name, email: p.email, role: p.role },
        };
      }
      async function accessible(q: SQL, bid: any) {
        const booking = await one(
          q,
          "SELECT * FROM bookings WHERE id=$1 AND location_id=$2",
          [bid, user.location_id],
        );
        if (
          !booking ||
          (user.role === "customer" && booking.user_id !== user.id)
        )
          fail(404, "Booking not found.");
        if (
          user.role === "staff" &&
          businessDate(booking.start_at) !== businessDate()
        )
          fail(403, "Staff can view today’s queue only.");
        return booking;
      }
    } catch (e: any) {
      if (e instanceof Failure) {
        if (e.status === 429) responseHeaders["Retry-After"] = "900";
        return Response.json(
          { error: e.message },
          { status: e.status, headers: responseHeaders },
        );
      }
      console.error("API request failed:", e.code || e.name);
      return Response.json(
        { error: "We could not complete that request. Please try again." },
        { status: 500, headers: responseHeaders },
      );
    }
  };
}
function payfastConfigured(config: Config) {
  return !!(
    config.payfastMerchantId &&
    config.payfastMerchantKey &&
    config.payfastPassphrase
  );
}
function onlinePaymentEnabled(config: Config) {
  if (payfastConfigured(config)) return !!config.payfastSandbox || !!config.livePayments;
  return !!config.yocoKey &&
    (!config.yocoKey.startsWith("sk_live_") || !!config.livePayments);
}
async function requestRefund(q: SQL, b: any, reason: string) {
  const p = await one(
    q,
    "SELECT * FROM payments WHERE booking_id=$1 AND status='paid' ORDER BY paid_at LIMIT 1",
    [b.id],
  );
  if (!p) fail(409, "There is no collected payment to refund.");
  if (
    !(await one(
      q,
      "SELECT id FROM refunds WHERE payment_id=$1 AND status IN ('requested','completed')",
      [p.id],
    ))
  )
    await q.query(
      "INSERT INTO refunds(id,payment_id,amount,status,reason) VALUES($1,$2,$3,'requested',$4)",
      [id(), p.id, p.amount, reason],
    );
}
async function paid(q: SQL, p: any) {
  if (p.status === "paid") return;
  let booking = await one(q, "SELECT * FROM bookings WHERE id=$1", [
    p.booking_id,
  ]);
  if (booking.payment_status === "paid") {
    await q.query("UPDATE payments SET status='reconciliation' WHERE id=$1", [
      p.id,
    ]);
    return;
  }
  await q.query("UPDATE payments SET status='paid',paid_at=now() WHERE id=$1", [
    p.id,
  ]);
  const late =
    booking.status === "Expired" ||
    booking.status === "Cancelled" ||
    (booking.hold_until && +new Date(booking.hold_until) < Date.now());
  await q.query(
    "UPDATE bookings SET payment_status=$1,hold_until=NULL,status=$2 WHERE id=$3",
    [
      late ? "needs-review" : "paid",
      late ? "Expired" : booking.status,
      booking.id,
    ],
  );
  booking = { ...booking, payment_status: late ? "needs-review" : "paid" };
  await earned(q, booking);
  await notify(
    q,
    booking,
    late
      ? "Payment received after the reservation expired. Your appointment is not confirmed; the owner will arrange a refund or new booking."
      : "Payment received. Your receipt is available.",
  );
}

async function completeRefund(
  q: SQL,
  refund: any,
  bookingId: string,
  reference: string,
) {
  await q.query(
    "UPDATE refunds SET status='completed',completed_at=now(),external_ref=$1 WHERE id=$2",
    [reference, refund.id],
  );
  await q.query("UPDATE bookings SET payment_status='refunded' WHERE id=$1", [
    bookingId,
  ]);
  await q.query(
    "UPDATE promotions SET active=false WHERE code IN (SELECT code FROM referral_vouchers WHERE booking_id=$1)",
    [bookingId],
  );
  await q.query(
    "INSERT INTO loyalty_transactions(id,user_id,booking_id,kind,stamps) SELECT $1,user_id,booking_id,'reverse',-stamps FROM loyalty_transactions WHERE booking_id=$2 AND kind='earn' ON CONFLICT(booking_id,kind) DO NOTHING",
    [id(), bookingId],
  );
}
