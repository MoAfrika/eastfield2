import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createPayFastCheckout,
  isPayFastSourceIp,
  parsePayFastNotification,
  verifyPayFastSignature,
} from "../server/payments.js";

const passphrase = "eastfield-sandbox-passphrase";

test("PayFast checkout signs a hosted sandbox payment and ITN URL", () => {
  const checkout = createPayFastCheckout(
    {
      merchantId: "10000100",
      merchantKey: "sandbox-key",
      passphrase,
      sandbox: true,
    },
    {
      id: "booking-123",
      reference: "EF-1234ABCD",
      total: 12500,
      service_name: "Wash & vacuum",
    },
    "https://eastfieldcarwash.vercel.app",
  );
  assert.equal(checkout.url, "https://sandbox.payfast.co.za/eng/process");
  assert.equal(checkout.fields.amount, "125.00");
  assert.equal(
    checkout.fields.notify_url,
    "https://eastfieldcarwash.vercel.app/api/webhook/payfast",
  );
  assert.equal(verifyPayFastSignature(checkout.fields, passphrase), true);
  assert.equal(
    verifyPayFastSignature({ ...checkout.fields, amount: "1.00" }, passphrase),
    false,
  );
});

test("PayFast ITN parser preserves fields and rejects duplicates", () => {
  assert.deepEqual(parsePayFastNotification("a=first+value&b=two"), {
    a: "first value",
    b: "two",
  });
  assert.throws(() => parsePayFastNotification("a=one&a=two"), /Duplicate/);
});

test("PayFast source validation accepts published ranges and rejects spoofed IPs", () => {
  assert.equal(isPayFastSourceIp("197.97.145.150"), true);
  assert.equal(isPayFastSourceIp("41.74.179.223"), true);
  assert.equal(isPayFastSourceIp("8.8.8.8"), false);
  assert.equal(isPayFastSourceIp(undefined), false);
});
