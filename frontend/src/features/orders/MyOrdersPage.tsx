import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { formatOrderStatus } from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import { formatEventDateTime, formatPricePkr } from '../events/events.formatters';
import { statusBadgeClass } from './order-status-badge';
import { fetchMyOrders } from './orders.api';
import styles from './Orders.module.css';
import type { OrderStatus } from './orders.types';

const STATUS_FILTERS: Array<{ label: string; value: OrderStatus | '' }> = [
  { label: 'All Orders', value: '' },
  { label: 'Pending Payment', value: 'PENDING_PAYMENT' },
  { label: 'Paid', value: 'PAID' },
  { label: 'Expired', value: 'EXPIRED' },
  { label: 'Under Review', value: 'REVIEW_REQUIRED' },
  { label: 'Refund Pending', value: 'REFUND_PENDING' },
  { label: 'Refunded', value: 'REFUNDED' },
];

export function MyOrdersPage() {
  const [searchParams] = useSearchParams();
  const [statusFilter, setStatusFilter] = useState<OrderStatus | ''>('');
  const [page, setPage] = useState(1);
  const paymentNotice = searchParams.get('payment');

  const ordersQuery = useQuery({
    queryKey: ['orders', 'mine', statusFilter, page],
    queryFn: () =>
      fetchMyOrders({
        status: statusFilter || undefined,
        page,
        limit: 20,
      }),
    retry: false,
  });

  const orders = ordersQuery.data?.items ?? [];
  const meta = ordersQuery.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.limit)) : 1;

  return (
    <section className={styles.page}>
      <div className={styles.headerRow}>
        <div>
          <span className={styles.kicker}>MY ORDERS</span>
          <h1 className={styles.title}>Ticket Orders</h1>
          <p className={styles.subtitle}>
            Track your checkout orders, unit price snapshots, and expiry
            windows.
          </p>
        </div>
        <Link to="/events" className={styles.primaryBtn}>
          Browse Events
        </Link>
      </div>

      {paymentNotice === 'unverified' ? (
        <AuthBanner
          tone="warning"
          title="Payment Return Could Not Be Verified"
          message="Browser redirects do not confirm payments on their own. Open your order below to inspect the server-verified payment status."
        />
      ) : null}

      <div
        className={styles.filterRow}
        role="group"
        aria-label="Filter orders by status"
      >
        {STATUS_FILTERS.map((tab) => (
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
          title="Unable to Load Orders"
          message={parseApiError(ordersQuery.error).message}
        />
      ) : ordersQuery.isLoading ? (
        <div className={styles.card}>Loading your orders…</div>
      ) : orders.length === 0 ? (
        <div className={styles.card}>
          <h2 className={styles.sectionTitle}>No Orders Found</h2>
          <p className={styles.muted}>
            {statusFilter
              ? `You have no orders with "${formatOrderStatus(statusFilter)}" status.`
              : 'When you start checkout for an event, your orders will appear here.'}
          </p>
        </div>
      ) : (
        <div className={styles.card}>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Ticket Tier</th>
                  <th>Qty</th>
                  <th>Total</th>
                  <th>Status</th>
                  <th>Created / Expires</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td>
                      <strong>{order.event.title}</strong>
                      <div className={styles.helperText}>{order.event.venue}</div>
                    </td>
                    <td>{order.ticketType.name}</td>
                    <td className={styles.mono}>{order.quantity}</td>
                    <td className={styles.mono}>
                      {formatPricePkr(order.totalAmountPaisa)}
                    </td>
                    <td>
                      <span className={statusBadgeClass(order.status)}>
                        {formatOrderStatus(order.status)}
                      </span>
                    </td>
                    <td className={styles.helperText}>
                      <div>Created {formatEventDateTime(order.createdAt)}</div>
                      {order.status === 'PENDING_PAYMENT' ? (
                        <div>Expires {formatEventDateTime(order.expiresAt)}</div>
                      ) : null}
                    </td>
                    <td>
                      <Link
                        to={`/orders/${order.id}`}
                        className={styles.secondaryBtn}
                      >
                        View
                      </Link>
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
