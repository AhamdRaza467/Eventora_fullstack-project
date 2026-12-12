import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { AuthBanner } from '../auth/components/AuthBanner';
import {
  formatEventDateRange,
  formatEventDateTime,
  formatPricePkr,
} from '../events/events.formatters';
import { statusBadgeClass } from './order-status-badge';
import { fetchMyOrderDetails } from './orders.api';
import styles from './Orders.module.css';

function getCountdownLabel(expiresAtIso: string, nowMs: number): string {
  const diffSec = Math.max(
    0,
    Math.floor((new Date(expiresAtIso).getTime() - nowMs) / 1000),
  );
  if (diffSec === 0) return 'Checkout window elapsed';
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s left`;
}

export function OrderDetailPage() {
  const { orderId = '' } = useParams();
  const [nowMs, setNowMs] = useState(() => Date.now());

  const detailQuery = useQuery({
    queryKey: ['orders', 'detail', orderId],
    queryFn: () => fetchMyOrderDetails(orderId),
    enabled: Boolean(orderId),
    retry: false,
  });

  useEffect(() => {
    if (detailQuery.data?.status !== 'PENDING_PAYMENT') return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [detailQuery.data?.status]);

  if (detailQuery.isLoading) {
    return <div className={styles.card}>Loading order details…</div>;
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <section className={styles.page}>
        <Link to="/orders" className={styles.backLink}>
          ← Back to My Orders
        </Link>
        <AuthBanner
          tone="error"
          title="Order Unavailable"
          message={
            detailQuery.error
              ? parseApiError(detailQuery.error).message
              : 'Order not found.'
          }
        />
      </section>
    );
  }

  const order = detailQuery.data;

  return (
    <section className={styles.page}>
      <Link to="/orders" className={styles.backLink}>
        ← Back to My Orders
      </Link>

      <div className={styles.headerRow}>
        <div>
          <span className={styles.kicker}>ORDER DETAILS</span>
          <h1 className={styles.title}>{order.event.title}</h1>
          <p className={styles.mono}>{order.id}</p>
        </div>
        <span className={statusBadgeClass(order.status)}>{order.status}</span>
      </div>

      {order.event.status === 'CANCELLED' ? (
        <AuthBanner
          tone="error"
          title="Event Cancelled"
          message="This event has been cancelled by the organizer."
        />
      ) : null}

      <div className={styles.layoutGrid}>
        <div className={styles.card}>
          <div>
            <h2 className={styles.sectionTitle}>Price Snapshot &amp; Schedule</h2>
            <p className={styles.helperText}>
              Unit price and total are locked at checkout time.
            </p>
          </div>

          <dl className={styles.dl}>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Event schedule</dt>
              <dd>
                {formatEventDateRange(
                  order.event.startTime,
                  order.event.endTime,
                )}
              </dd>
            </div>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Venue</dt>
              <dd>{order.event.venue}</dd>
            </div>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Ticket tier</dt>
              <dd>
                <strong>{order.ticketType.name}</strong>
              </dd>
            </div>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Quantity</dt>
              <dd className={styles.mono}>{order.quantity}</dd>
            </div>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Unit price snapshot</dt>
              <dd className={styles.mono}>
                {formatPricePkr(order.unitPricePaisa)}
              </dd>
            </div>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Total amount</dt>
              <dd className={styles.priceValue}>
                {formatPricePkr(order.totalAmountPaisa)}
              </dd>
            </div>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Created at</dt>
              <dd className={styles.mono}>
                {formatEventDateTime(order.createdAt)}
              </dd>
            </div>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Checkout expires</dt>
              <dd className={styles.mono}>
                {formatEventDateTime(order.expiresAt)}
                {order.status === 'PENDING_PAYMENT'
                  ? ` (${getCountdownLabel(order.expiresAt, nowMs)})`
                  : ''}
              </dd>
            </div>
            {order.paidAt ? (
              <div className={styles.dlRow}>
                <dt className={styles.muted}>Paid at</dt>
                <dd className={styles.mono}>{formatEventDateTime(order.paidAt)}</dd>
              </div>
            ) : null}
          </dl>

          <div>
            <h3 className={styles.sectionTitle} style={{ fontSize: '1.05rem' }}>
              Attendees ({order.attendees.length})
            </h3>
            <ul className={styles.attendeeList} style={{ marginTop: '0.6rem' }}>
              {order.attendees.map((attendee) => (
                <li key={attendee.seqNo} className={styles.attendeeItem}>
                  <span className={styles.mono}>#{attendee.seqNo}</span>
                  <span>{attendee.name}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <aside className={styles.summaryCard}>
          <h2 className={styles.sectionTitle}>Payment &amp; Tickets Status</h2>
          <p className={styles.muted}>
            {order.payment
              ? `Payment status: ${order.payment.status}`
              : 'Payment initiation and QR ticket issuance belong to the next milestone.'}
          </p>
          {order.event.status === 'PUBLISHED' ? (
            <Link
              to={`/events/${order.event.id}`}
              className={styles.secondaryBtn}
            >
              View Public Event
            </Link>
          ) : null}
        </aside>
      </div>
    </section>
  );
}
