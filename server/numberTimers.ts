/**
 * Timing rules for virtual numbers on BOTH servers (Server 1 = Grizzly, Server 2 = SMS Cool).
 *
 *  - Every number lives for NUMBER_LIFETIME_MS (20 minutes).
 *  - Cancel & Refund unlocks only after CANCEL_LOCK_MS, because the providers refuse
 *    early cancellations and the customer would just see errors. Server 1 = 5 minutes, Server 2 = 3 minutes.
 *  - When the 20 minutes end with no code, the customer is refunded automatically within seconds.
 */
export const NUMBER_LIFETIME_MS = 20 * 60_000;
/** Server 1 (Grizzly): Cancel & Refund unlocks 5 minutes after purchase. */
export const CANCEL_LOCK_MS = 5 * 60_000;
/** Server 2 (SMS Cool): Cancel & Refund unlocks 3 minutes after purchase. */
export const CANCEL_LOCK_SMS_MS = 3 * 60_000;

/** When Cancel & Refund unlocks for an order (older orders without the field fall back to createdAt). */
export const cancelOpensAt = (o: { createdAt: number; cancelAvailableAt?: number | null }, lockMs: number = CANCEL_LOCK_MS) =>
  o.cancelAvailableAt || o.createdAt + lockMs;

/** "3:41" style wait text for error messages. */
export const waitText = (ms: number) => {
  const s = Math.max(1, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
