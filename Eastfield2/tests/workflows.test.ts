import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHmac } from "node:crypto";
import { localDB } from "../scripts/local-db.js";
import { createApp, businessDate } from "../server/app.js";
import { settings } from "../server/seed.js";
import { verifyWebhook } from "../server/payments.js";
let fixture: Awaited<ReturnType<typeof localDB>>,
  app: ReturnType<typeof createApp>;
const origin = "http://test.local",
  secret =
    "whsec_" +
    Buffer.from("test-signing-secret-do-not-deploy").toString("base64");
const tomorrow = () => businessDate(Date.now() + 86400000);
before(async () => {
  fixture = await localDB();
  app = createApp(fixture.db, {
    demo: true,
    origin,
    yocoKey: "sk_test_placeholder",
    webhookSecret: secret,
  });
});
after(async () => fixture.close());
beforeEach(async () => {
  await fixture.db.query("TRUNCATE referrals CASCADE");
  await fixture.db.query("TRUNCATE bookings CASCADE");
  await fixture.db.query(
    "TRUNCATE audit_events,webhook_events,sessions,rate_limits",
  );
  await fixture.db.query("UPDATE locations SET settings=$1", [settings]);
});
async function request(path: string, body?: any, cookie = "", handler = app) {
  const r = await handler(
    new Request(origin + "/api" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  return {
    status: r.status,
    body: await r.json(),
    cookie: r.headers.get("set-cookie")?.split(";")[0] || "",
  };
}
async function auth(role = "customer") {
  return (await request("/auth/demo", { role })).cookie;
}
function draft(extra: any = {}) {
  return {
    serviceId: "exterior",
    vehicleId: "demo-car",
    category: "standard",
    extras: [],
    date: tomorrow(),
    start: tomorrow() + "T10:00:00+02:00",
    method: "arrival",
    key: randomUUID(),
    ...extra,
  };
}
async function booking(extra: any = {}, cookie?: string) {
  return request("/bookings", draft(extra), cookie || (await auth()));
}
async function signedWebhook(ev: any, tamper = false) {
  const raw = JSON.stringify(ev),
    ts = String(Math.floor(Date.now() / 1000)),
    id = "delivery-" + ev.id;
  const signature = createHmac("sha256", Buffer.from(secret.slice(6), "base64"))
    .update(`${id}.${ts}.${raw}`)
    .digest("base64");
  const r = await app(
    new Request(origin + "/api/webhook/yoco", {
      method: "POST",
      headers: {
        "webhook-id": id,
        "webhook-timestamp": ts,
        "webhook-signature": "v1," + (tamper ? "wrong" : signature),
      },
      body: raw,
    }),
  );
  return { status: r.status, body: await r.json() };
}
async function onlineBooking() {
  const result = await booking({ method: "online" });
  assert.equal(result.status, 200);
  await fixture.db.query(
    "INSERT INTO payments(id,booking_id,provider,provider_ref,amount,status) VALUES('payment',$1,'yoco','checkout_1',$2,'pending')",
    [result.body.id, result.body.total],
  );
  return result.body;
}
function event(b: any, extra: any = {}) {
  return {
    id: "event-1",
    type: "payment.succeeded",
    payload: {
      id: "pay_1",
      status: "succeeded",
      amount: b.total,
      currency: "ZAR",
      mode: "test",
      metadata: { checkoutId: "checkout_1" },
      ...extra,
    },
  };
}
test("customer creates a persistent booking; server ignores a forged total", async () => {
  const b = await booking({ total: 1 });
  assert.equal(b.status, 200);
  assert.equal(b.body.total, 8000);
  assert.equal(
    (await fixture.db.query("SELECT count(*)::int n FROM bookings")).rows[0].n,
    1,
  );
});
test("simultaneous final-slot requests admit only one booking", async () => {
  await fixture.db.query("UPDATE locations SET settings=$1", [
    { ...settings, capacity: 1 },
  ]);
  const cookie = await auth();
  const results = await Promise.all([booking({}, cookie), booking({}, cookie)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    (await fixture.db.query("SELECT count(*)::int n FROM bookings")).rows[0].n,
    1,
  );
});
test("repeated booking taps are idempotent and changed retries rejected", async () => {
  const cookie = await auth(),
    d = draft();
  const [a, b] = await Promise.all([
    request("/bookings", d, cookie),
    request("/bookings", d, cookie),
  ]);
  assert.equal(a.status, 200);
  assert.equal(a.body.id, b.body.id);
  assert.equal(
    (await request("/bookings", { ...d, serviceId: "valet" }, cookie)).status,
    409,
  );
});
test("closures and hours prevent reservations", async () => {
  assert.equal(
    (await booking({ start: tomorrow() + "T07:00:00+02:00" })).status,
    409,
  );
  await fixture.db.query("UPDATE locations SET settings=$1", [
    { ...settings, closedDates: [tomorrow()] },
  ]);
  assert.equal((await booking()).status, 409);
});
test("service duration, extra duration and buffer consume capacity", async () => {
  await fixture.db.query("UPDATE locations SET settings=$1", [
    { ...settings, capacity: 1 },
  ]);
  assert.equal((await booking({ extras: ["tyres"] })).status, 200);
  assert.equal(
    (await booking({ start: tomorrow() + "T10:45:00+02:00" })).status,
    409,
  );
  assert.equal(
    (await booking({ start: tomorrow() + "T11:00:00+02:00" })).status,
    200,
  );
  assert.equal(
    (
      await booking({
        serviceId: "valet",
        start: tomorrow() + "T16:00:00+02:00",
      })
    ).status,
    409,
  );
});
test("customer cannot read or change another customer’s booking or vehicle", async () => {
  const own = await booking(),
    other = await auth("other");
  assert.equal(
    (await request("/booking?id=" + own.body.id, undefined, other)).status,
    404,
  );
  assert.equal(
    (
      await request(
        "/booking/action",
        { id: own.body.id, action: "cancel" },
        other,
      )
    ).status,
    404,
  );
  assert.equal((await request("/bookings", draft(), other)).status, 403);
  assert.equal(
    (await request("/state", undefined, other)).body.bookings.length,
    0,
  );
});
test("staff and customers cannot change settings, roles, services or record cash", async () => {
  for (const cookie of [await auth(), await auth("staff")]) {
    for (const path of ["/settings", "/role", "/service", "/payment/record"])
      assert.equal(
        (
          await request(
            path,
            { ...settings, id: "sample", method: "cash" },
            cookie,
          )
        ).status,
        path === "/payment/record" ? 404 : 403,
      );
  }
});
test("unauthenticated operations and cross-origin writes are rejected", async () => {
  assert.equal((await request("/bookings", draft())).status, 401);
  const r = await app(
    new Request(origin + "/api/auth/demo", {
      method: "POST",
      headers: {
        Origin: "http://evil.local",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ role: "admin" }),
    }),
  );
  assert.equal(r.status, 403);
});
test("production disables role switching and simulated payments", async () => {
  assert.throws(() => createApp(fixture.db, { demo: true, production: true }));
  const prod = createApp(fixture.db, { demo: false, production: true, origin });
  assert.equal(
    (await request("/auth/demo", { role: "admin" }, "", prod)).status,
    403,
  );
  const cookie = await auth();
  assert.equal(
    (await request("/bookings", draft({ method: "demo" }), cookie, prod))
      .status,
    403,
  );
});
test("booking remains unpaid until trusted confirmation; browser return does not pay", async () => {
  const b = await onlineBooking();
  assert.equal(b.payment_status, "unpaid");
  const detail = await request(
    "/booking?id=" + b.id + "&payment=success",
    undefined,
    await auth(),
  );
  assert.equal(detail.body.payment_status, "unpaid");
  const ev = event(b);
  ev.type = "payment.failed";
  ev.payload.status = "failed";
  assert.equal((await signedWebhook(ev)).status, 200);
  assert.equal(
    (
      await fixture.db.query(
        "SELECT payment_status FROM bookings WHERE id=$1",
        [b.id],
      )
    ).rows[0].payment_status,
    "unpaid",
  );
});
test("signed duplicate webhooks produce one payment and one loyalty award", async () => {
  const b = await onlineBooking();
  await fixture.db.query("UPDATE bookings SET status='Completed' WHERE id=$1", [
    b.id,
  ]);
  const first = await signedWebhook(event(b)),
    second = await signedWebhook(event(b));
  assert.equal(first.status, 200);
  assert.equal(second.body.duplicate, true);
  assert.equal(
    (await fixture.db.query("SELECT count(*)::int n FROM loyalty_transactions"))
      .rows[0].n,
    1,
  );
});
test("bad webhook signature, wrong amount and wrong mode are rejected", async () => {
  const b = await onlineBooking();
  assert.equal((await signedWebhook(event(b), true)).status, 401);
  assert.equal((await signedWebhook(event(b, { amount: 1 }))).status, 400);
  assert.equal((await signedWebhook(event(b, { mode: "live" }))).status, 400);
  assert.equal(
    (await fixture.db.query("SELECT status FROM payments")).rows[0].status,
    "pending",
  );
});
test("old signatures are rejected", () => {
  assert.throws(() =>
    verifyWebhook(
      "{}",
      new Headers({
        "webhook-id": "x",
        "webhook-timestamp": "1",
        "webhook-signature": "v1,bad",
      }),
      secret,
    ),
  );
});
test("late successful payment releases capacity and flags owner reconciliation", async () => {
  await fixture.db.query("UPDATE locations SET settings=$1", [
    { ...settings, capacity: 1 },
  ]);
  const b = await onlineBooking();
  await fixture.db.query(
    "UPDATE bookings SET hold_until=now()-interval '1 minute' WHERE id=$1",
    [b.id],
  );
  assert.equal((await booking()).status, 200);
  assert.equal((await signedWebhook(event(b))).status, 200);
  const actual = (
    await fixture.db.query("SELECT * FROM bookings WHERE id=$1", [b.id])
  ).rows[0];
  assert.equal(actual.payment_status, "needs-review");
  assert.equal(actual.status, "Expired");
});
test("rescheduling atomically releases the old slot and preserves price", async () => {
  await fixture.db.query("UPDATE locations SET settings=$1", [
    { ...settings, capacity: 1 },
  ]);
  const cookie = await auth(),
    a = await booking({}, cookie);
  const action = await request(
    "/booking/action",
    {
      id: a.body.id,
      action: "reschedule",
      start: tomorrow() + "T12:00:00+02:00",
    },
    cookie,
  );
  assert.equal(action.status, 200);
  assert.equal((await booking()).status, 200);
  assert.equal(
    (await booking({ start: tomorrow() + "T12:00:00+02:00" })).status,
    409,
  );
  assert.equal(
    (
      await fixture.db.query("SELECT total FROM bookings WHERE id=$1", [
        a.body.id,
      ])
    ).rows[0].total,
    8000,
  );
});
test("failed reschedule preserves the original reservation", async () => {
  await fixture.db.query("UPDATE locations SET settings=$1", [
    { ...settings, capacity: 1 },
  ]);
  const cookie = await auth(),
    a = await booking({}, cookie);
  await booking({ start: tomorrow() + "T12:00:00+02:00" });
  assert.equal(
    (
      await request(
        "/booking/action",
        {
          id: a.body.id,
          action: "reschedule",
          start: tomorrow() + "T12:00:00+02:00",
        },
        cookie,
      )
    ).status,
    409,
  );
  assert.equal((await booking()).status, 409);
});
test("walk-ins share capacity; owner override requires a reason and is audited", async () => {
  await fixture.db.query("UPDATE locations SET settings=$1", [
    { ...settings, capacity: 1 },
  ]);
  await booking();
  const d = draft({
      walkin: true,
      customerName: "Test guest",
      make: "Ford",
      model: "Fiesta",
      colour: "Blue",
      registration: "DEMO TEST",
    }),
    cookie = await auth("admin");
  assert.equal((await request("/bookings", d, cookie)).status, 409);
  assert.equal(
    (await request("/bookings", { ...d, override: true }, cookie)).status,
    400,
  );
  assert.equal(
    (
      await request(
        "/bookings",
        {
          ...d,
          override: true,
          overrideReason: "Extra staff and approved overflow bay",
        },
        cookie,
      )
    ).status,
    200,
  );
  const replay = await request(
    "/bookings",
    {
      ...d,
      override: true,
      overrideReason: "Extra staff and approved overflow bay",
    },
    cookie,
  );
  assert.equal(replay.status, 200);
  assert.equal(
    (await fixture.db.query("SELECT count(*)::int n FROM bookings")).rows[0].n,
    2,
  );
  assert.equal(
    (
      await fixture.db.query(
        "SELECT count(*)::int n FROM audit_events WHERE detail->>'overrideReason' IS NOT NULL",
      )
    ).rows[0].n,
    1,
  );
});
test("staff status updates become visible to customer and hide financial details", async () => {
  const b = await booking();
  const now = new Date(),
    end = new Date(+now + 3600000);
  await fixture.db.query(
    "UPDATE bookings SET start_at=$1,end_at=$2 WHERE id=$3",
    [now, end, b.body.id],
  );
  const staff = await auth("staff");
  assert.equal(
    (
      await request(
        "/booking/action",
        { id: b.body.id, action: "status", status: "Checked in" },
        staff,
      )
    ).status,
    200,
  );
  assert.equal(
    (await request("/booking?id=" + b.body.id, undefined, await auth())).body
      .status,
    "Checked in",
  );
  const queue = (await request("/state", undefined, staff)).body;
  assert.equal(queue.bookings[0].total, undefined);
  assert.equal(queue.payments, undefined);
  assert.equal(queue.bookings[0].paymentConfirmed, false);
  await request("/payment/record", { id: b.body.id, method: "cash" }, await auth("admin"));
  const confirmed = (await request("/state", undefined, staff)).body.bookings[0];
  assert.equal(confirmed.paymentConfirmed, true);
  assert.equal(confirmed.payment_status, undefined);
  assert.equal(confirmed.total, undefined);
  assert.equal(
    (await request("/booking?id=" + b.body.id, undefined, staff)).body.total,
    undefined,
  );
});
test("loyalty requires completion and payment; cash retry and refund do not duplicate", async () => {
  const b = await booking(),
    cookie = await auth("admin");
  await request("/payment/record", { id: b.body.id, method: "cash" }, cookie);
  assert.equal(
    (await fixture.db.query("SELECT count(*)::int n FROM loyalty_transactions"))
      .rows[0].n,
    0,
  );
  await request("/payment/record", { id: b.body.id, method: "cash" }, cookie);
  assert.equal(
    (await fixture.db.query("SELECT count(*)::int n FROM payments")).rows[0].n,
    1,
  );
  for (const status of [
    "Checked in",
    "Washing",
    "Quality check",
    "Ready",
    "Completed",
  ])
    assert.equal(
      (
        await request(
          "/booking/action",
          { id: b.body.id, action: "status", status },
          cookie,
        )
      ).status,
      200,
    );
  assert.equal(
    (
      await fixture.db.query(
        "SELECT sum(stamps)::int n FROM loyalty_transactions",
      )
    ).rows[0].n,
    1,
  );
  await request(
    "/refund",
    { id: b.body.id, reason: "Customer requested" },
    cookie,
  );
  await request("/refund", { id: b.body.id, reason: "Duplicate" }, cookie);
  const refund = (await fixture.db.query("SELECT * FROM refunds")).rows[0];
  assert.equal(refund.status, "requested");
  await request(
    "/refund/complete",
    { id: refund.id, reference: "voucher-001" },
    cookie,
  );
  await request(
    "/refund/complete",
    { id: refund.id, reference: "voucher-001" },
    cookie,
  );
  assert.equal(
    (
      await fixture.db.query(
        "SELECT sum(stamps)::int n FROM loyalty_transactions",
      )
    ).rows[0].n,
    0,
  );
  const state = (await request("/state", undefined, cookie)).body;
  assert.equal(
    state.payments.reduce((n: number, p: any) => n + p.amount, 0) -
      state.refunds
        .filter((r: any) => r.status === "completed")
        .reduce((n: number, r: any) => n + r.amount, 0),
    0,
  );
});
test("promotion can be redeemed once and historical prices survive catalogue changes", async () => {
  const cookie = await auth(),
    b = await booking({ promo: "FRESH10" }, cookie);
  assert.equal(b.body.total, 7200);
  assert.equal(
    (
      await booking(
        { promo: "FRESH10", start: tomorrow() + "T12:00:00+02:00" },
        cookie,
      )
    ).status,
    409,
  );
  const admin = await auth("admin");
  assert.equal(
    (
      await request(
        "/service",
        {
          id: "exterior",
          name: "Exterior wash",
          description: "A fresh finish.",
          price: 9000,
          duration: 30,
        },
        admin,
      )
    ).status,
    200,
  );
  assert.equal(
    (await request("/booking?id=" + b.body.id, undefined, cookie)).body.total,
    7200,
  );
  await fixture.db.query("UPDATE services SET price=8000 WHERE id='exterior'");
});
test("customer can register, log in, save a vehicle and log out; role is never user supplied", async () => {
  const email = randomUUID() + "@example.test",
    signup = await request("/auth/signup", {
      name: "New customer",
      email,
      password: "long-test-password",
      role: "admin",
    });
  assert.equal(signup.status, 200);
  assert.equal(signup.body.user.role, "customer");
  assert.equal(
    (
      await request(
        "/vehicles",
        {
          make: "Kia",
          model: "Picanto",
          colour: "Blue",
          registration: "TEST GP",
          category: "standard",
        },
        signup.cookie,
      )
    ).status,
    200,
  );
  await request("/auth/logout", {}, signup.cookie);
  assert.equal((await request("/state", undefined, signup.cookie)).status, 401);
  assert.equal(
    (await request("/auth/login", { email, password: "long-test-password" }))
      .status,
    200,
  );
});
test("signed refund success completes once and a failure remains uncompleted", async () => {
  const b = await onlineBooking();
  await signedWebhook(event(b));
  const cookie = await auth("admin");
  await request("/refund", { id: b.id, reason: "Return payment" }, cookie);
  const failed = {
    ...event(b),
    id: "refund-failed",
    type: "refund.failed",
    payload: { ...event(b).payload, status: "failed" },
  };
  assert.equal((await signedWebhook(failed)).status, 200);
  assert.equal(
    (await fixture.db.query("SELECT status FROM refunds")).rows[0].status,
    "failed",
  );
  const success = {
    ...event(b),
    id: "refund-success",
    type: "refund.succeeded",
  };
  assert.equal((await signedWebhook(success)).status, 200);
  assert.equal((await signedWebhook(success)).body.duplicate, true);
  assert.equal(
    (await fixture.db.query("SELECT status FROM refunds")).rows[0].status,
    "completed",
  );
  assert.equal(
    (await fixture.db.query("SELECT payment_status FROM bookings")).rows[0]
      .payment_status,
    "refunded",
  );
});
test("loyalty redemption cannot be repeated and cancellation restores it once", async () => {
  await fixture.db.query(
    "INSERT INTO loyalty_transactions(id,user_id,kind,stamps) VALUES($1,'demo-customer','demo-opening',10)",
    [randomUUID()],
  );
  const cookie = await auth(),
    b = await booking({ reward: true }, cookie);
  assert.equal(b.status, 200);
  assert.equal(b.body.total, 0);
  assert.equal(
    (
      await booking(
        { reward: true, start: tomorrow() + "T12:00:00+02:00" },
        cookie,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await request(
        "/booking/action",
        { id: b.body.id, action: "cancel" },
        cookie,
      )
    ).status,
    200,
  );
  assert.equal((await request("/state", undefined, cookie)).body.balance, 10);
  assert.equal(
    (
      await request(
        "/booking/action",
        { id: b.body.id, action: "cancel" },
        cookie,
      )
    ).status,
    409,
  );
});

test("wash rewards require ten stamps, and nine cannot redeem", async () => {
  const cookie = await auth();
  assert.equal((await request("/catalog")).body.settings.loyaltyTarget, 10);
  await fixture.db.query(
    "INSERT INTO loyalty_transactions(id,user_id,kind,stamps) VALUES($1,'demo-customer','opening',9)",
    [randomUUID()],
  );
  assert.equal((await booking({ reward: true }, cookie)).status, 400);
  await fixture.db.query(
    "INSERT INTO loyalty_transactions(id,user_id,kind,stamps) VALUES($1,'demo-customer','opening',1)",
    [randomUUID()],
  );
  assert.equal((await booking({ reward: true }, cookie)).status, 200);
});
test("wash photos are private and can only be uploaded by the wash team", async () => {
  const customer = await auth(),
    other = await auth("other"),
    admin = await auth("admin");
  const wash = await booking({}, customer);
  const image =
    "data:image/jpeg;base64," +
    Buffer.from([255, 216, 255, 217]).toString("base64");
  assert.equal(
    (
      await request(
        "/booking/photo",
        { id: wash.body.id, stage: "before", image },
        customer,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await request(
        "/booking/photo",
        {
          id: wash.body.id,
          stage: "before",
          image: "data:image/svg+xml;base64,AAAA",
        },
        admin,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await request(
        "/booking/photo",
        { id: wash.body.id, stage: "before", image },
        admin,
      )
    ).status,
    200,
  );
  assert.equal(
    (await request("/booking/photos?id=" + wash.body.id, undefined, other))
      .status,
    404,
  );
  assert.equal(
    (await request("/booking/photos?id=" + wash.body.id, undefined, customer))
      .body.photos.length,
    1,
  );
});
test("referral vouchers unlock once after a paid completion and belong to their recipients", async () => {
  const customer = await auth(),
    other = await auth("other"),
    admin = await auth("admin");
  assert.equal(
    (await request("/referral", { code: "demo-customer" }, customer)).status,
    400,
  );
  assert.equal(
    (await request("/referral", { code: "demo-other" }, customer)).status,
    200,
  );
  assert.equal(
    (await request("/referral", { code: "demo-other" }, customer)).status,
    409,
  );
  assert.equal(
    (await request("/referral", { code: "demo-customer" }, other)).status,
    409,
  );
  const wash = await booking({}, customer);
  await fixture.db.query("UPDATE bookings SET status='Completed' WHERE id=$1", [
    wash.body.id,
  ]);
  assert.equal(
    (await request("/state", undefined, customer)).body.vouchers.length,
    0,
  );
  assert.equal(
    (
      await request(
        "/payment/record",
        { id: wash.body.id, method: "cash" },
        admin,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await request(
        "/payment/record",
        { id: wash.body.id, method: "cash" },
        admin,
      )
    ).status,
    200,
  );
  const vouchers = (await request("/state", undefined, customer)).body.vouchers;
  assert.equal(vouchers.length, 1);
  assert.equal(
    (await request("/state", undefined, other)).body.vouchers.length,
    1,
  );
  assert.equal(
    (
      await request(
        "/quote",
        {
          serviceId: "exterior",
          category: "standard",
          extras: [],
          promo: vouchers[0].code,
        },
        admin,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await request(
        "/quote",
        {
          serviceId: "exterior",
          category: "standard",
          extras: [],
          promo: vouchers[0].code,
        },
        customer,
      )
    ).body.total,
    7200,
  );
  assert.equal((await request("/state", undefined, customer)).body.balance, 1);
});
test("queue estimates expose aggregate wait only and ready alerts persist", async () => {
  const customer = await auth(),
    admin = await auth("admin");
  const wash = await booking({}, customer);
  await fixture.db.query(
    "UPDATE bookings SET status='Washing',start_at=now()-interval '5 minutes',end_at=now()+interval '20 minutes' WHERE id=$1",
    [wash.body.id],
  );
  const queue = await request("/queue-estimate");
  assert.equal(queue.status, 200);
  assert.equal(queue.body.waiting, 1);
  assert.equal(queue.body.minutes, 0);
  assert.equal(queue.body.bookings, undefined);
  await request(
    "/booking/action",
    { id: wash.body.id, action: "status", status: "Quality check" },
    admin,
  );
  assert.equal(
    (
      await request(
        "/booking/action",
        { id: wash.body.id, action: "status", status: "Ready" },
        admin,
      )
    ).status,
    200,
  );
  assert.ok(
    (await request("/state", undefined, customer)).body.notifications.some(
      (n: any) => n.message.includes("Your car is ready for collection"),
    ),
  );
});

test("ten paid washes redeem a free selected wash including SUV surcharge; only extras remain payable", async () => {
  const customer = await auth(),
    admin = await auth("admin");
  await fixture.db.query(
    "INSERT INTO loyalty_transactions(id,user_id,kind,stamps) VALUES($1,'demo-customer','opening',10)",
    [randomUUID()],
  );
  const free = await request(
    "/quote",
    { serviceId: "valet", category: "suv", extras: [], reward: true },
    customer,
  );
  assert.equal(free.status, 200);
  assert.equal(free.body.total, 0);
  assert.equal(free.body.discount, 38000);
  const extras = await request(
    "/quote",
    { serviceId: "valet", category: "suv", extras: ["tyres"], reward: true },
    customer,
  );
  assert.equal(extras.body.total, 2500);
  const wash = await booking(
    { serviceId: "valet", extras: ["tyres"], reward: true },
    customer,
  );
  assert.equal(wash.status, 200);
  assert.equal(wash.body.total, 2500);
  await fixture.db.query("UPDATE bookings SET status='Completed' WHERE id=$1", [
    wash.body.id,
  ]);
  assert.equal(
    (
      await request(
        "/payment/record",
        { id: wash.body.id, method: "cash" },
        admin,
      )
    ).status,
    200,
  );
  assert.equal((await request("/state", undefined, customer)).body.balance, 0);
});

test("recovery tokens are hashed, single-use, expire and revoke existing sessions", async () => {
  const sent: { email: string; token: string }[] = [];
  const recovery = createApp(fixture.db, {
    demo: false,
    origin,
    sendReset: async (email, token) => {
      sent.push({ email, token });
    },
  });
  const email = randomUUID() + "@example.test";
  const signup = await request(
    "/auth/signup",
    { email, name: "Recovery test", password: "original-password-123" },
    "",
    recovery,
  );
  assert.equal(signup.status, 200);
  const known = await request("/auth/forgot", { email }, "", recovery);
  const unknown = await request(
    "/auth/forgot",
    { email: "absent@example.test" },
    "",
    recovery,
  );
  assert.deepEqual(known.body, unknown.body);
  assert.equal(sent.length, 1);
  const token = sent[0].token;
  const stored = (
    await fixture.db.query(
      "SELECT token_hash FROM password_resets WHERE user_id=$1",
      [signup.body.user.id],
    )
  ).rows[0];
  assert.notEqual(stored.token_hash, token);
  assert.equal(
    (await request("/auth/reset", { token, password: "short" }, "", recovery))
      .status,
    400,
  );
  const attempts = await Promise.all(
    [1, 2].map(() =>
      request(
        "/auth/reset",
        { token, password: "new-password-123456" },
        "",
        recovery,
      ),
    ),
  );
  assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 400]);
  assert.equal(
    (await request("/state", undefined, signup.cookie, recovery)).status,
    401,
  );
  assert.equal(
    (
      await request(
        "/auth/login",
        { email, password: "original-password-123" },
        "",
        recovery,
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await request(
        "/auth/login",
        { email, password: "new-password-123456" },
        "",
        recovery,
      )
    ).status,
    200,
  );
  await request("/auth/forgot", { email }, "", recovery);
  await fixture.db.query(
    "UPDATE password_resets SET expires_at=now()-interval '1 minute'",
  );
  assert.equal(
    (
      await request(
        "/auth/reset",
        { token: sent[1].token, password: "another-password-123" },
        "",
        recovery,
      )
    ).status,
    400,
  );
});

test("recovery is unavailable without delivery and per-account requests are throttled", async () => {
  assert.equal(
    (await request("/auth/forgot", { email: "nobody@example.test" })).status,
    503,
  );
  const handler = createApp(fixture.db, {
    demo: false,
    origin,
    sendReset: async () => {},
  });
  for (let i = 0; i < 3; i++)
    assert.equal(
      (
        await request(
          "/auth/forgot",
          { email: "unknown@example.test" },
          "",
          handler,
        )
      ).status,
      200,
    );
  assert.equal(
    (
      await request(
        "/auth/forgot",
        { email: "unknown@example.test" },
        "",
        handler,
      )
    ).status,
    429,
  );
});

test("invalid JSON structures, methods, oversized byte bodies and extras are rejected", async () => {
  for (const body of [null, [], "string", 123])
    assert.equal((await request("/auth/login", body)).status, 400);
  const method = await app(
    new Request(origin + "/api/catalog", { method: "DELETE" }),
  );
  assert.equal(method.status, 405);
  assert.equal(method.headers.get("allow"), "GET, POST");
  assert.equal(
    (await request("/auth/login", { email: "é".repeat(17000) })).status,
    413,
  );
  const b = await booking({ extras: { bad: true } });
  assert.equal(b.status, 400);
  const invalidNumber = await request(
    "/service",
    { name: "Invalid", description: "Test", price: false, duration: 15 },
    await auth("admin"),
  );
  assert.equal(invalidNumber.status, 400);
});

test("trusted client IP throttles credential attacks across changing email addresses", async () => {
  const handler = createApp(fixture.db, { demo: false, origin });
  await fixture.db.query("INSERT INTO rate_limits VALUES($1,60,now())", [
    "auth-ip:" +
      (await import("node:crypto"))
        .createHash("sha256")
        .update("192.0.2.7")
        .digest("hex"),
  ]);
  const response = await handler(
    new Request(origin + "/api/auth/login", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ email: "new@example.test", password: "whatever" }),
    }),
    "192.0.2.7",
  );
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "900");
});

test("cancelled and expired bookings cannot be resurrected through status updates", async () => {
  const b = await booking();
  const owner = await auth("admin");
  for (const status of ["Cancelled", "Expired", "No-show", "Completed"]) {
    await fixture.db.query("UPDATE bookings SET status=$1 WHERE id=$2", [
      status,
      b.body.id,
    ]);
    assert.equal(
      (
        await request(
          "/booking/action",
          { id: b.body.id, action: "status", status: "Booked" },
          owner,
        )
      ).status,
      409,
    );
  }
});

test("customers cannot hoard more than five future bookings", async () => {
  const cookie = await auth();
  for (let i = 0; i < 5; i++) {
    const b = await booking(
      { start: tomorrow() + `T${String(8 + i).padStart(2, "0")}:00:00+02:00` },
      cookie,
    );
    assert.equal(b.status, 200);
  }
  assert.equal(
    (await booking({ start: tomorrow() + "T14:00:00+02:00" }, cookie)).status,
    409,
  );
});

test("waitlist is private, duplicate safe, and customers can cancel their own request", async () => {
  const customer = await auth();
  const joined = await request("/waitlist", { serviceId: "exterior", date: tomorrow() }, customer);
  assert.equal(joined.status, 200);
  assert.equal((await request("/waitlist", { serviceId: "exterior", date: tomorrow() }, customer)).status, 409);
  const state = await request("/state", undefined, customer);
  assert.equal(state.status, 200);
  const entry = state.body.waitlist[0];
  assert.equal(entry.service_name, "Exterior wash");
  const other = await auth("staff");
  assert.equal((await request("/waitlist/cancel", { id: entry.id }, other)).status, 403);
  assert.equal((await request("/waitlist/cancel", { id: entry.id }, customer)).status, 200);
});

test("privacy requests require an account and only admins can resolve them", async () => {
  const customer = await auth();
  assert.equal((await request("/privacy-request", {kind:"deletion",details:"Please delete my account."}, customer)).status, 200);
  const state = await request("/state", undefined, customer);
  const entry = state.body.privacyRequests[0];
  assert.equal(entry.kind,"deletion");
  assert.equal((await request("/privacy-request/review",{id:entry.id,status:"completed",resolution:"Reviewed"},customer)).status,403);
  const admin=await auth("admin");
  assert.equal((await request("/privacy-request/review",{id:entry.id,status:"in_review",resolution:"Identity check"},admin)).status,200);
  assert.equal((await request("/privacy-request/review",{id:entry.id,status:"completed",resolution:"Processed"},admin)).status,200);
});

test("WhatsApp service updates require a valid number and remain separately opted in", async () => {
  const customer=await auth();
  assert.equal((await request("/profile",{name:"Customer",phone:"",whatsappServiceUpdates:true},customer)).status,400);
  assert.equal((await request("/profile",{name:"Customer",phone:"bad-number",whatsappServiceUpdates:true},customer)).status,400);
  assert.equal((await request("/profile",{name:"Customer",phone:"082 123 4567",whatsappServiceUpdates:true},customer)).status,200);
  const state=await request("/state",undefined,customer);
  assert.equal(state.body.user.phone,"0821234567");
  assert.equal(state.body.user.whatsapp_service_updates,true);
});

test("PayFast sandbox checkout and notifications reconcile one booking once", async (t) => {
  const { createHash } = await import("node:crypto");
  const handler = createApp(fixture.db, {
    demo: true, payfastMerchantId: "10000100", payfastMerchantKey: "test-key",
    payfastPassphrase: "test-passphrase", payfastSandbox: true,
  });
  const call = async (path: string, body: object, cookie: string) => {
    const response = await handler(new Request("https://test.local/api" + path, {
      method: "POST", headers: { Origin: "https://test.local", "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify(body),
    }));
    assert.equal(response.status, 200);
    return response.json();
  };
  const customer = await auth();
  const wash = await call("/bookings", draft({ method: "online" }), customer);
  const checkout = await call("/checkout", { id: wash.id }, customer);
  assert.equal(checkout.url, "https://sandbox.payfast.co.za/eng/process");
  assert.equal(checkout.fields.m_payment_id, wash.id);
  t.mock.method(globalThis, "fetch", async (url: string) => {
    assert.equal(url, "https://sandbox.payfast.co.za/eng/query/validate");
    return new Response("VALID");
  });
  const notify = async (status: string) => {
    const fields = new URLSearchParams({ merchant_id: "10000100", m_payment_id: wash.id,
      pf_payment_id: "test-receipt", amount_gross: checkout.fields.amount, payment_status: status });
    fields.set("signature", createHash("md5").update(fields.toString() + "&passphrase=test-passphrase").digest("hex"));
    const response = await handler(new Request("https://test.local/api/webhook/payfast", {
      method: "POST", body: fields,
    }), "197.97.145.150");
    assert.equal(response.status, 200);
    return response.json();
  };
  const paymentState = async () => (await fixture.db.query(
    "SELECT payment_status FROM bookings WHERE id=$1", [wash.id])).rows[0].payment_status;
  await notify("CANCELLED");
  assert.equal(await paymentState(), "unpaid");
  await notify("COMPLETE");
  assert.equal(await paymentState(), "paid");
  assert.deepEqual(await notify("COMPLETE"), { duplicate: true });
  assert.equal((await fixture.db.query("SELECT count(*)::int AS n FROM webhook_events")).rows[0].n, 1);
});

test("December Wash Champion counts only December bookings in South African time", async () => {
  const staff = await auth("staff");
  const { user } = (await request("/state", undefined, staff)).body;
  const wash = await booking();
  for (const [start, expected] of [
    ["2026-11-30T21:59:59Z", 0], ["2026-11-30T22:00:00Z", 1],
    ["2026-12-31T21:59:59Z", 1], ["2026-12-31T22:00:00Z", 0],
  ] as const) {
    await fixture.db.query(
      "UPDATE bookings SET assigned_to=$1,status='Completed',payment_status='paid',start_at=$2,end_at=$2::timestamptz + interval '30 minutes' WHERE id=$3",
      [user.id, start, wash.body.id],
    );
    const state = await request("/state", undefined, staff);
    assert.equal(state.body.champion.washes, expected, start);
  }
});
