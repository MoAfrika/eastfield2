/** External delivery stays off until a real adapter and customer consent are configured.
 * In-app notifications are persisted by app.ts and do not depend on this adapter.
 * Implement a provider with stable idempotency keys; keep failures in an outbox for retry.
 */
export interface NotificationMessage {
  id: string;
  recipient: string;
  text: string;
  category: "service" | "marketing";
  consent: boolean;
}
export interface NotificationAdapter {
  send(
    message: NotificationMessage,
    idempotencyKey: string,
  ): Promise<{ providerId: string }>;
}
export async function deliver(
  message: NotificationMessage,
  adapter?: NotificationAdapter,
) {
  if (!adapter) return { status: "not-configured" as const };
  if (!message.consent) return { status: "no-consent" as const };
  try {
    const sent = await adapter.send(message, message.id);
    return { status: "delivered" as const, providerId: sent.providerId };
  } catch {
    return { status: "retry" as const, idempotencyKey: message.id };
  }
}
