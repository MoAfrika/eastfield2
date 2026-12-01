import { createHmac, createHash, timingSafeEqual } from "node:crypto";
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

type PayFastConfig = {
  merchantId: string;
  merchantKey: string;
  passphrase: string;
  sandbox: boolean;
};

const payfastHost = (sandbox: boolean) =>
  sandbox ? "sandbox.payfast.co.za" : "www.payfast.co.za";

function payfastSignature(fields: Record<string, string>, passphrase: string) {
  const pairs = Object.entries(fields)
    .filter(([key, value]) => key !== "signature" && value.trim() !== "")
    .map(([key, value]) => `${key}=${encodeURIComponent(value.trim()).replace(/%20/g, "+")}`);
  if (passphrase) pairs.push(`passphrase=${encodeURIComponent(passphrase.trim()).replace(/%20/g, "+")}`);
  return createHash("md5").update(pairs.join("&")).digest("hex");
}

export function createPayFastCheckout(
  config: PayFastConfig,
  booking: any,
  origin: string,
) {
  const base = new URL(origin);
  if (base.protocol !== "https:" && base.hostname !== "localhost")
    throw new Error("PayFast requires a secure HTTPS application origin.");
  const fields: Record<string, string> = {
    merchant_id: config.merchantId,
    merchant_key: config.merchantKey,
    return_url: new URL("/?payment=return", base).href,
    cancel_url: new URL("/?payment=cancelled", base).href,
    notify_url: new URL("/api/webhook/payfast", base).href,
    m_payment_id: booking.id,
    amount: (booking.total / 100).toFixed(2),
    item_name: `Eastfield wash ${booking.reference}`.slice(0, 100),
    item_description: booking.service_name.slice(0, 255),
  };
  fields.signature = payfastSignature(fields, config.passphrase);
  return {
    url: `https://${payfastHost(config.sandbox)}/eng/process`,
    fields,
  };
}

export function parsePayFastNotification(raw: string) {
  const params = new URLSearchParams(raw),
    fields: Record<string, string> = {};
  for (const [key, value] of params) {
    if (Object.hasOwn(fields, key)) throw new Error("Duplicate ITN field");
    fields[key] = value;
  }
  return fields;
}

export function verifyPayFastSignature(
  fields: Record<string, string>,
  passphrase: string,
) {
  const signature = fields.signature || "";
  const expected = payfastSignature(fields, passphrase);
  const providedBytes = Buffer.from(signature, "hex"),
    expectedBytes = Buffer.from(expected, "hex");
  return (
    /^[a-f0-9]{32}$/i.test(signature) &&
    providedBytes.length === expectedBytes.length &&
    timingSafeEqual(providedBytes, expectedBytes)
  );
}

export function isPayFastSourceIp(value: string | undefined) {
  if (!value || !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value)) return false;
  const octets = value.split(".").map(Number);
  if (octets.some((octet) => octet < 0 || octet > 255)) return false;
  const address =
    (((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0);
  // PayFast's published ITN source ranges (keep these aligned with their docs).
  return [
    ["197.97.145.144", 28],
    ["41.74.179.192", 27],
    ["102.216.36.0", 28],
    ["102.216.36.128", 28],
    ["144.126.193.139", 32],
  ].some(([network, prefix]) => {
    const base = String(network)
      .split(".")
      .map(Number)
      .reduce((n, octet) => ((n << 8) | octet) >>> 0, 0);
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - Number(prefix))) >>> 0;
    return (address & mask) >>> 0 === (base & mask) >>> 0;
  });
}

export async function validatePayFastNotification(
  fields: Record<string, string>,
  sandbox: boolean,
) {
  const payload = new URLSearchParams();
  for (const [key, value] of Object.entries(fields))
    if (key !== "signature") payload.append(key, value);
  const response = await fetch(
    `https://${payfastHost(sandbox)}/eng/query/validate`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: payload.toString(),
      signal: AbortSignal.timeout(10000),
    },
  );
  return response.ok && (await response.text()).trim() === "VALID";
}
