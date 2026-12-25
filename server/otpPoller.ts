import { db } from './db.js';
import { numberProvider } from './numbers.js';
import { refundNumberOrder } from './orderRefund.js';

let pollerInterval: NodeJS.Timeout | null = null;
let isPolling = false;

/** Marks an order as completed with its code (once). */
function completeWithCode(orderId: string, code: string) {
  const order = db.getOrderById(orderId);
  if (!order || order.status !== 'WAITING_SMS' || order.refunded) return;
  const now = Date.now();
  db.updateOrder(order.id, { status: 'COMPLETED', otpCode: code, receivedAt: now });
  numberProvider.finishOrder(order.serverId, order.providerOrderId);
  db.addNotification({
    id: 'notif_' + now + '_' + Math.random().toString(36).substring(2, 6),
    userId: order.userId,
    title: `SMS Code Received: ${code}`,
    message: `Your verification code for ${order.serviceName} on ${order.phoneNumber} is: ${code}`,
    type: 'OTP_RECEIVED',
    read: false,
    createdAt: now
  });
}

export function startOtpPoller() {
  if (pollerInterval) return;

  console.log('[OTP Poller] Starting real-time OTP monitor (3s interval)...');
  pollerInterval = setInterval(async () => {
    if (isPolling) return;
    isPolling = true;

    try {
      const activeOrders = db.getActiveOrders();

      for (const order of activeOrders) {
        const now = Date.now();

        // 1. 20 minutes are up and no code arrived: release the number and refund the customer straight away.
        if (now >= order.expiresAt) {
          // One last look, so a code that arrived in the final seconds is not lost.
          const last = await numberProvider.checkOtpStatus(order.serverId, order.providerOrderId).catch(() => null);
          if (last?.status === 'RECEIVED' && last.code) { completeWithCode(order.id, last.code); continue; }

          // Release the line at the provider. The refund does not wait on this: the customer got no code.
          await numberProvider.cancelOrder(order.serverId, order.providerOrderId).catch(() => null);

          if (refundNumberOrder(order.id, 'EXPIRED', 'Auto refund (no code in 20 minutes)')) {
            console.log(`[OTP Poller] Order ${order.id} expired with no code. Customer refunded.`);
          }
          continue;
        }

        // 2. Poll the provider for the code
        const res = await numberProvider.checkOtpStatus(order.serverId, order.providerOrderId);

        if (res.status === 'RECEIVED' && res.code) {
          console.log(`[OTP Poller] OTP received for order ${order.id}`);
          completeWithCode(order.id, res.code);
        } else if (res.status === 'CANCELLED') {
          // The provider closed the number itself: refund once.
          console.log(`[OTP Poller] Order ${order.id} was cancelled by provider. Refunding.`);
          refundNumberOrder(order.id, 'CANCELLED', 'Refund for cancelled order');
        }
      }
    } catch (err) {
      console.error('[OTP Poller] Error during poll cycle:', err);
    } finally {
      isPolling = false;
    }
  }, 3000);
}
