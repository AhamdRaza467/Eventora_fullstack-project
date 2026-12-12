import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import {
  formatOrderStatus,
  formatPaymentStatus,
  formatReviewReason,
} from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import { fetchOrgEventDetails } from '../events/events.api';
import { formatEventDateTime, formatPricePkr } from '../events/events.formatters';
import { statusBadgeClass } from '../orders/order-status-badge';
import styles from '../orders/Orders.module.css';
import type { OrderStatus } from '../orders/orders.types';
import { fetchOrgEventOrders } from './org-orders.api';

const ORDER_FILTERS: Array<{ label: string; value: OrderStatus | '' }> = [
  { label: 'All Orders', value: '' },
  { label: 'Pending Payment', value: 'PENDING_PAYMENT' },
  { label: 'Paid', value: 'PAID' },
  { label: 'Expired', value: 'EXPIRED' },
  { label: 'Review Required', value: 'REVIEW_REQUIRED' },
  { label: 'Refund Pending', value: 'REFUND_PENDING' },
  { label: 'Refunded', value: 'REFUNDED' },
];

export function OrgEventOrdersPage() {
  const { organizationId = '', eventId = '' } = useParams();
  const [statusFilter, setStatusFilter] = useState<OrderStatus | ''>('');
  const [page, setPage] = useState(1);

  const eventQuery = useQuery({
    queryKey: ['organizations', organizationId, 'events', eventId],
    queryFn: () => fetchOrgEventDetails(organizationId, eventId),
    enabled: Boolean(organizationId) && Boolean(eventId),
    retry: false,
  });

  const ordersQuery = useQuery({
    queryKey: [
      'organizations',
      organizationId,
      'events',
      eventId,
      'orders',
      statusFilter,
      page,
    ],
    queryFn: () =>
      fetchOrgEventOrders(organizationId, eventId, {
        status: statusFilter || undefined,
        page,
        limit: 20,
      }),
    enabled: Boolean(organizationId) && Boolean(eventId) && eventQuery.isSuccess,
    retry: false,
  });

  if (eventQuery.isLoading) {
    return <div className={styles.card}>Loading event orders…</div>;
  }

  if (eventQuery.isError || !eventQuery.data) {
    return (
      <section className={styles.page}>
        <Link
          to={`/organizations/${organizationId}/events`}
          className={styles.backLink}
        >
          ← Back to Events
        </Link>
        <AuthBanner
          tone="error"
          message={
            eventQuery.error
              ? parseApiError(eventQuery.error).message
              : 'Event not found.'
          }
        />
      </section>
    );
  }

  const event = eventQuery.data;
  const orders = ordersQuery.data?.items ?? [];
  const meta = ordersQuery.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.limit)) : 1;

  return (
    <section className={styles.page}>
      <div className={styles.headerRow}>
        <div>
          <Link
            to={`/organizations/${organizationId}/events/${eventId}`}
            className={styles.backLink}
          >
            ← Back to {event.title}
          </Link>
          <span
            className={styles.kicker}
            style={{ display: 'block', marginTop: '0.5rem' }}
          >
            EVENT ORDERS
          </span>
          <h1 className={styles.title}>{event.title} — Orders</h1>
          <p className={styles.subtitle}>
            Track ticket orders, payment references, and review statuses for
            this event.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
          <Link
            to={`/organizations/${organizationId}/events/${eventId}/reports`}
            className={styles.secondaryBtn}
          >
            Reports &amp; Buyers
          </Link>
          <Link
            to={`/organizations/${organizationId}/orders/needs-review`}
            className={styles.secondaryBtn}
          >
            Needs-Review Queue →
          </Link>
        </div>
      </div>

      <div
        className={styles.filterRow}
        role="group"
        aria-label="Filter event orders by status"
      >
        {ORDER_FILTERS.map((tab) => (
          <button
            key={tab.label}
            type="button"
            onClick={() => {
              setStatusFilter(tab.value);
              setPage(1);
            }}
            className={`${styles.chip} ${
              statusFilter === tab.value ? styles.chipActive : ''
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {ordersQuery.isError ? (
        <AuthBanner
          tone="error"
          message={parseApiError(ordersQuery.error).message}
        />
      ) : ordersQuery.isLoading ? (
        <div className={styles.card}>Loading orders…</div>
      ) : orders.length === 0 ? (
        <div className={styles.card}>
          <h2 className={styles.sectionTitle}>No Orders Found</h2>
          <p className={styles.muted}>
            {statusFilter
              ? `No orders with "${formatOrderStatus(statusFilter)}" status for this event.`
              : 'No customer orders have been placed for this event yet.'}
          </p>
        </div>
      ) : (
        <div className={styles.card}>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Purchaser</th>
                  <th>Ticket Tier</th>
                  <th>Total</th>
                  <th>Status</th>
                  <th>Payment Ref</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td>
                      <strong>{order.purchaser.name}</strong>
                      <div className={styles.mono}>{order.id}</div>
                    </td>
                    <td>
                      {order.ticketType.name} × {order.quantity}
                    </td>
                    <td className={styles.mono}>
                      {formatPricePkr(order.totalAmountPaisa)}
                    </td>
                    <td>
                      <span className={statusBadgeClass(order.status)}>
                        {formatOrderStatus(order.status)}
                      </span>
                      {order.reviewReason ? (
                        <div className={styles.helperText}>
                          Reason: {formatReviewReason(order.reviewReason)}
                        </div>
                      ) : null}
                    </td>
                    <td className={styles.helperText}>
                      {order.payment ? (
                        <>
                          <div>{formatPaymentStatus(order.payment.status)}</div>
                          <div className={styles.mono}>
                            {order.payment.merchantReference}
                          </div>
                        </>
                      ) : (
                        'Not started'
                      )}
                    </td>
                    <td className={styles.mono}>
                      {formatEventDateTime(order.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {meta && meta.total > meta.limit ? (
            <div className={styles.pagination}>
              <span className={styles.helperText}>
                Page {meta.page} of {totalPages} ({meta.total} total)
              </span>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
