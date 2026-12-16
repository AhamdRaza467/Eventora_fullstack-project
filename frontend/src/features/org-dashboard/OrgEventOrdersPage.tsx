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
import {
  formatEventDateTime,
  formatPricePkr,
} from '../events/events.formatters';
import { statusBadgeClass } from '../orders/order-status-badge';
import afterhours from '../../styles/Afterhours.module.css';
import styles from './EventOperations.module.css';
import { EventOperationsLoading } from './EventOperationsLoading';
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
    enabled:
      Boolean(organizationId) && Boolean(eventId) && eventQuery.isSuccess,
    retry: false,
  });

  if (eventQuery.isLoading) {
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
        <EventOperationsLoading message="Loading event orders…" />
      </section>
    );
  }

  if (eventQuery.isError || !eventQuery.data) {
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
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
    <section
      className={`${afterhours.theme} ${styles.page}`}
      aria-labelledby="event-orders-title"
    >
      <header className={styles.hero}>
        <div>
          <Link
            to={`/organizations/${organizationId}/events/${eventId}`}
            className={styles.backLink}
          >
            ← Back to {event.title}
          </Link>
          <span className={styles.kicker}>EVENT ORDERS</span>
          <h1 id="event-orders-title" className={styles.title}>
            {event.title} — Orders
          </h1>
          <p className={styles.subtitle}>
            Track ticket orders, payment references, and review statuses for
            this event.
          </p>
        </div>

        <nav className={styles.headerActions} aria-label="Event order tools">
          <Link
            to={`/organizations/${organizationId}/events/${eventId}/reports`}
            className={styles.primaryBtn}
          >
            Reports &amp; Buyers
          </Link>
          <Link
            to={`/organizations/${organizationId}/orders/needs-review`}
            className={styles.secondaryBtn}
          >
            Needs-Review Queue →
          </Link>
        </nav>
      </header>

      <div className={styles.filterPanel}>
        <span className={styles.filterLabel}>Order status</span>
        <div
          className={styles.filterRow}
          role="group"
          aria-label="Filter event orders by status"
        >
          {ORDER_FILTERS.map((tab) => (
            <button
              key={tab.label}
              type="button"
              aria-pressed={statusFilter === tab.value}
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
      </div>

      {ordersQuery.isError ? (
        <AuthBanner
          tone="error"
          message={parseApiError(ordersQuery.error).message}
        />
      ) : ordersQuery.isLoading ? (
        <EventOperationsLoading message="Loading orders…" />
      ) : orders.length === 0 ? (
        <div className={`${styles.card} ${styles.stateCard}`} role="status">
          <span className={styles.stateMark} aria-hidden="true">
            ◇
          </span>
          <h2 className={styles.sectionTitle}>No Orders Found</h2>
          <p className={styles.muted}>
            {statusFilter
              ? `No orders with "${formatOrderStatus(statusFilter)}" status for this event.`
              : 'No customer orders have been placed for this event yet.'}
          </p>
        </div>
      ) : (
        <div className={styles.card}>
          <div className={styles.sectionHeading}>
            <h2 id="order-activity-title" className={styles.sectionTitle}>
              Order activity
            </h2>
            <p id="orders-scroll-hint" className={styles.helperText}>
              Purchaser, ticket and payment details. Scroll horizontally to view
              all columns.
            </p>
          </div>
          <div
            className={styles.tableWrap}
            role="region"
            tabIndex={0}
            aria-labelledby="order-activity-title"
            aria-describedby="orders-scroll-hint"
          >
            <table className={`${styles.table} ${styles.ordersTable}`}>
              <caption className={styles.srOnly}>
                Event orders, purchasers and payments
              </caption>
              <thead>
                <tr>
                  <th scope="col">Purchaser</th>
                  <th scope="col">Ticket Tier</th>
                  <th scope="col">Total</th>
                  <th scope="col">Status</th>
                  <th scope="col">Payment Ref</th>
                  <th scope="col">Created</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td>
                      <strong>{order.purchaser.name}</strong>
                      <div className={styles.identifier}>{order.id}</div>
                    </td>
                    <td>
                      {order.ticketType.name} × {order.quantity}
                    </td>
                    <td className={styles.numeric}>
                      {formatPricePkr(order.totalAmountPaisa)}
                    </td>
                    <td>
                      <span
                        className={`${styles.statusBadge} ${statusBadgeClass(order.status)}`}
                      >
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
                          <div className={styles.identifier}>
                            {order.payment.merchantReference}
                          </div>
                        </>
                      ) : (
                        'Not started'
                      )}
                    </td>
                    <td className={`${styles.mono} ${styles.dateCell}`}>
                      {formatEventDateTime(order.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {meta && meta.total > meta.limit ? (
            <nav className={styles.pagination} aria-label="Event orders pages">
              <span className={styles.helperText} role="status">
                Page {meta.page} of {totalPages} ({meta.total} total)
              </span>
              <div className={styles.paginationActions}>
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
            </nav>
          ) : null}
        </div>
      )}
    </section>
  );
}
