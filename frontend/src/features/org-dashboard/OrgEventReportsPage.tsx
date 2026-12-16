import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { formatTicketStatus } from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import afterhours from '../../styles/Afterhours.module.css';
import { fetchOrgEventDetails } from '../events/events.api';
import { formatPricePkr } from '../events/events.formatters';
import orderStyles from '../orders/Orders.module.css';
import styles from './EventOperations.module.css';
import { EventOperationsLoading } from './EventOperationsLoading';
import { fetchEventBuyers, fetchEventStats } from './org-reports.api';

function ticketBadgeClass(status: string): string {
  if (status === 'CHECKED_IN') return orderStyles.badgePaid;
  if (status === 'VOIDED') return orderStyles.badgeExpired;
  return orderStyles.badgePending;
}

export function OrgEventReportsPage() {
  const { organizationId = '', eventId = '' } = useParams();
  const [page, setPage] = useState(1);

  const eventQuery = useQuery({
    queryKey: ['organizations', organizationId, 'events', eventId],
    queryFn: () => fetchOrgEventDetails(organizationId, eventId),
    enabled: Boolean(organizationId) && Boolean(eventId),
    retry: false,
  });

  const statsQuery = useQuery({
    queryKey: ['organizations', organizationId, 'events', eventId, 'stats'],
    queryFn: () => fetchEventStats(organizationId, eventId),
    enabled:
      Boolean(organizationId) && Boolean(eventId) && eventQuery.isSuccess,
    retry: false,
  });

  const buyersQuery = useQuery({
    queryKey: [
      'organizations',
      organizationId,
      'events',
      eventId,
      'buyers',
      page,
    ],
    queryFn: () =>
      fetchEventBuyers(organizationId, eventId, { page, limit: 20 }),
    enabled:
      Boolean(organizationId) && Boolean(eventId) && eventQuery.isSuccess,
    retry: false,
  });

  if (eventQuery.isLoading) {
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
        <EventOperationsLoading message="Loading event reports…" />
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
  const stats = statsQuery.data;
  const buyers = buyersQuery.data?.items ?? [];
  const meta = buyersQuery.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.limit)) : 1;

  return (
    <section
      className={`${afterhours.theme} ${styles.page}`}
      aria-labelledby="event-reports-title"
    >
      <header className={styles.hero}>
        <div>
          <Link
            to={`/organizations/${organizationId}/events/${eventId}`}
            className={styles.backLink}
          >
            ← Back to {event.title}
          </Link>
          <span className={styles.kicker}>EVENT REPORTS &amp; BUYERS</span>
          <h1 id="event-reports-title" className={styles.title}>
            {event.title} — Analytics
          </h1>
          <p className={styles.subtitle}>
            Read-only sales revenue, attendance rate, and ticket holder list.
          </p>
        </div>

        <nav className={styles.headerActions} aria-label="Event report tools">
          <Link
            to={`/organizations/${organizationId}/events/${eventId}/orders`}
            className={styles.primaryBtn}
          >
            Event Orders
          </Link>
          <Link
            to={`/organizations/${organizationId}/events/${eventId}/scanners`}
            className={styles.secondaryBtn}
          >
            Scanners
          </Link>
        </nav>
      </header>

      {statsQuery.isError ? (
        <AuthBanner
          tone="error"
          message={parseApiError(statsQuery.error).message}
        />
      ) : stats ? (
        <>
          <div
            className={styles.statsGrid}
            role="group"
            aria-label="Event statistics"
          >
            <div className={styles.summaryCard}>
              <span className={styles.metricLabel}>Paid Revenue</span>
              <strong className={styles.priceValue}>
                {formatPricePkr(stats.revenuePaisa)}
              </strong>
            </div>
            <div className={styles.summaryCard}>
              <span className={styles.metricLabel}>Tickets Sold</span>
              <strong className={styles.priceValue}>{stats.ticketsSold}</strong>
            </div>
            <div className={styles.summaryCard}>
              <span className={styles.metricLabel}>Checked In / Valid</span>
              <strong className={styles.priceValue}>
                {stats.checkedIn} / {stats.validTickets}
              </strong>
            </div>
            <div className={styles.summaryCard}>
              <span className={styles.metricLabel}>Attendance Rate</span>
              <strong className={styles.priceValue}>
                {stats.attendanceRate.toFixed(2)}%
              </strong>
            </div>
          </div>

          <div className={styles.card}>
            <div className={styles.sectionHeading}>
              <h2 id="tier-sales-title" className={styles.sectionTitle}>
                Sales by Ticket Tier
              </h2>
              <p id="tiers-scroll-hint" className={styles.helperText}>
                Ticket sales and capacity by tier. Scroll horizontally to view
                all columns.
              </p>
            </div>
            {stats.byTicketType.length === 0 ? (
              <p className={styles.muted}>No ticket tiers configured.</p>
            ) : (
              <div
                className={styles.tableWrap}
                role="region"
                tabIndex={0}
                aria-labelledby="tier-sales-title"
                aria-describedby="tiers-scroll-hint"
              >
                <table className={styles.table}>
                  <caption className={styles.srOnly}>
                    Sales by ticket tier
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Ticket Type</th>
                      <th scope="col">Sold</th>
                      <th scope="col">Capacity</th>
                      <th scope="col">Fill Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.byTicketType.map((tier) => {
                      const pct =
                        tier.quantity > 0
                          ? ((tier.sold / tier.quantity) * 100).toFixed(1)
                          : '0.0';
                      return (
                        <tr key={tier.ticketTypeId}>
                          <td>
                            <strong>{tier.name}</strong>
                          </td>
                          <td className={styles.numeric}>{tier.sold}</td>
                          <td className={styles.numeric}>{tier.quantity}</td>
                          <td className={styles.numeric}>{pct}%</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : (
        <EventOperationsLoading
          message="Loading event statistics…"
          variant="stats"
        />
      )}

      <div className={styles.card}>
        <div className={styles.sectionHeading}>
          <h2 id="buyers-title" className={styles.sectionTitle}>
            Buyers &amp; Check-in List ({meta?.total ?? buyers.length})
          </h2>
          <p className={styles.helperText}>
            One row per issued ticket, ordered alphabetically by attendee name.
          </p>
          <p id="buyers-scroll-hint" className={styles.helperText}>
            Scroll horizontally to view all columns.
          </p>
        </div>

        {buyersQuery.isError ? (
          <AuthBanner
            tone="error"
            message={parseApiError(buyersQuery.error).message}
          />
        ) : buyersQuery.isLoading ? (
          <EventOperationsLoading message="Loading buyers list…" />
        ) : buyers.length === 0 ? (
          <p className={styles.muted} role="status">
            No tickets have been issued for this event yet.
          </p>
        ) : (
          <div
            className={styles.tableWrap}
            role="region"
            tabIndex={0}
            aria-labelledby="buyers-title"
            aria-describedby="buyers-scroll-hint"
          >
            <table className={styles.table}>
              <caption className={styles.srOnly}>
                Ticket holders and check-in status
              </caption>
              <thead>
                <tr>
                  <th scope="col">Attendee</th>
                  <th scope="col">Ticket Type</th>
                  <th scope="col">Purchaser</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {buyers.map((row) => (
                  <tr key={row.ticketId}>
                    <td>
                      <strong>{row.attendeeName}</strong>
                    </td>
                    <td>{row.ticketTypeName}</td>
                    <td>{row.purchaserName}</td>
                    <td>
                      <span
                        className={`${styles.statusBadge} ${ticketBadgeClass(row.status)}`}
                      >
                        {formatTicketStatus(row.status)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {meta && meta.total > meta.limit ? (
          <nav className={styles.pagination} aria-label="Buyer list pages">
            <span className={styles.helperText} role="status">
              Page {meta.page} of {totalPages} ({meta.total} tickets)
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
    </section>
  );
}
