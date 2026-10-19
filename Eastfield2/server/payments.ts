import { createHmac, timingSafeEqual } from "node:crypto";
export function verifyWebhook(
  raw: string,
  headers: Headers,
  secret: string,
  now = Date.now(),
) {
  const id = headers.get("webhook-id"),
    ts = headers.get("webhook-timestamp"),
    sig = headers.get("webhook-signature");
  if (
    !id ||
    !ts ||
    !sig ||
    !/^\d+$/.test(ts) ||
    Math.abs(now / 1000 - Number(ts)) > 180 ||
    !secret.startsWith("whsec_")
  )
    throw new Error("Invalid webhook signature");
  const expected = createHmac("sha256", Buffer.from(secret.slice(6), "base64"))
    .update(`${id}.${ts}.${raw}`)
    .digest();
  const valid = sig.split(" ").some((part) => {
    if (!part.startsWith("v1,")) return false;
    const candidate = Buffer.from(part.slice(3), "base64");
    return (
      candidate.length === expected.length &&
      timingSafeEqual(candidate, expected)
    );
  });
  if (!valid) throw new Error("Invalid webhook signature");
  return JSON.parse(raw);
}
export async function createCheckout(
  key: string,
  booking: any,
  origin: string,
) {
  const r = await fetch("https://payments.yoco.com/api/checkouts", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      "Idempotency-Key": booking.id,
    },
    body: JSON.stringify({
      amount: booking.total,
      currency: "ZAR",
      externalId: booking.id,
      metadata: { bookingId: booking.id },
      successUrl: `${origin}/?payment=return`,
      cancelUrl: `${origin}/?payment=cancelled`,
      failureUrl: `${origin}/?payment=failed`,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok)
    throw new Error(
      "Checkout could not start. Your booking is held briefly; please retry.",
    );
  return r.json();
}
export async function refundCheckout(key: string, refund: any) {
  const r = await fetch(
    `https://payments.yoco.com/api/checkouts/${encodeURIComponent(refund.provider_ref)}/refund`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "Idempotency-Key": refund.id,
      },
      body: JSON.stringify({
        amount: refund.amount,
        metadata: { refundId: refund.id },
      }),
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!r.ok)
    throw new Error(
      "Refund request could not be sent. Retry with the same request.",
    );
  return r.json();
}
