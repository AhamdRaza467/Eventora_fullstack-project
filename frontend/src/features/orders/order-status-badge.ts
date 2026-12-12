import styles from './Orders.module.css';
import type { OrderStatus } from './orders.types';

export function statusBadgeClass(status: OrderStatus): string {
  if (status === 'PAID' || status === 'REFUNDED') return styles.badgePaid;
  if (status === 'PENDING_PAYMENT') return styles.badgePending;
  if (status === 'REVIEW_REQUIRED' || status === 'REFUND_PENDING') {
    return styles.badgeReview;
  }
  return styles.badgeExpired;
}
