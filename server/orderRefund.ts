import { db, Order } from './db.js';

/**
 * Returns a Server 1 order's money to the customer exactly once.
 * It re-reads the order right before paying, so a customer cancel and the
 * expiry timer landing at the same moment can never refund twice.
 */
export function refundNumberOrder(
  orderId: string,
  status: 'CANCELLED' | 'EXPIRED',
  why: string
): { order: Order; newBalance: number } | null {
  const order = db.getOrderById(orderId);
  if (!order || order.refunded || order.otpCode || order.status !== 'WAITING_SMS') return null;
  const user = db.getUserById(order.userId);
  if (!user) return null;

  const now = Date.now();
  const newBalance = user.balance + order.customerPrice;
  db.updateUser(user.id, { balance: newBalance });

  const txId = 'tx_ref_' + now + '_' + Math.random().toString(36).substring(2, 6);
  db.addTransaction({
    id: txId,
    userId: user.id,
    type: 'REFUND',
    amount: order.customerPrice,
    balanceAfter: newBalance,
    description: `${why}: ${order.serviceName} (${order.phoneNumber})`,
    referenceId: order.id,
    createdAt: now
  });

  const updated = db.updateOrder(order.id, {
    status,
    cancelledAt: now,
    refunded: true,
    refundAmount: order.customerPrice,
    refundTxId: txId
  }) as Order;

  db.addNotification({
    id: 'notif_' + now + '_' + Math.random().toString(36).substring(2, 6),
    userId: user.id,
    title: status === 'EXPIRED' ? 'No code received — refunded' : 'Number Cancelled & Refunded',
    message: status === 'EXPIRED'
      ? `No code arrived for ${order.serviceName} (${order.phoneNumber}) within 20 minutes. ₦${order.customerPrice.toLocaleString()} has been returned to your wallet.`
      : `Line for ${order.serviceName} (${order.phoneNumber}) was cancelled. ₦${order.customerPrice.toLocaleString()} has been returned to your wallet.`,
    type: 'REFUND_COMPLETED',
    read: false,
    createdAt: now
  });

  return { order: updated || db.getOrderById(order.id)!, newBalance };
}
