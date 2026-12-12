import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { formatTicketStatus } from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import checkinStyles from '../checkin/Checkin.module.css';
import { fetchOrgEventDetails } from '../events/events.api';
import { formatPricePkr } from '../events/events.formatters';
import orderStyles from '../orders/Orders.module.css';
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
    enabled: Boolean(organizationId) && Boolean(eventId) && eventQuery.isSuccess,
    retry: false,
  });

  const buyersQuery = useQuery({
    queryKey: ['organizations', organizationId, 'events', eventId, 'buyers', page],
    queryFn: () => fetchEventBuyers(organizationId, eventId, { page, limit: 20 }),
    enabled: Boolean(organizationId) && Boolean(eventId) && eventQuery.isSuccess,
    retry: false,
  });

  if (eventQuery.isLoading) {
    return <div className={orderStyles.card}>Loading event reports…</div>;
  }

  if (eventQuery.isError || !eventQuery.data) {
    return (
      <section className={orderStyles.page}>
        <Link
          to={`/organizations/${organizationId}/events`}
          className={orderStyles.backLink}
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
    <section className={orderStyles.page}>
      <div className={orderStyles.headerRow}>
        <div>
          <Link
            to={`/organizations/${organizationId}/events/${eventId}`}
            className={orderStyles.backLink}
          >
            ← Back to {event.title}
          </Link>
          <span
            className={orderStyles.kicker}
            style={{ display: 'block', marginTop: '0.5rem' }}
          >
            EVENT REPORTS &amp; BUYERS
          </span>
          <h1 className={orderStyles.title}>{event.title} — Analytics</h1>
          <p className={orderStyles.subtitle}>
            Read-only sales revenue, attendance rate, and ticket holder list.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
          <Link
            to={`/organizations/${organizationId}/events/${eventId}/orders`}
            className={orderStyles.secondaryBtn}
          >
            Event Orders
          </Link>
          <Link
            to={`/organizations/${organizationId}/events/${eventId}/scanners`}
            className={orderStyles.secondaryBtn}
          >
            Scanners
          </Link>
        </div>
      </div>

      {statsQuery.isError ? (
        <AuthBanner
          tone="error"
          message={parseApiError(statsQuery.error).message}
        />
      ) : stats ? (
        <>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
              gap: '1rem',
            }}
          >
            <div className={orderStyles.summaryCard}>
              <span className={orderStyles.kicker}>Paid Revenue</span>
              <strong className={orderStyles.priceValue}>
                {formatPricePkr(stats.revenuePaisa)}
              </strong>
            </div>
            <div className={orderStyles.summaryCard}>
              <span className={orderStyles.kicker}>Tickets Sold</span>
              <strong className={orderStyles.priceValue}>
                {stats.ticketsSold}
              </strong>
            </div>
            <div className={orderStyles.summaryCard}>
              <span className={orderStyles.kicker}>Checked In / Valid</span>
              <strong className={orderStyles.priceValue}>
                {stats.checkedIn} / {stats.validTickets}
              </strong>
            </div>
            <div className={orderStyles.summaryCard}>
              <span className={orderStyles.kicker}>Attendance Rate</span>
              <strong className={orderStyles.priceValue}>
                {stats.attendanceRate.toFixed(2)}%
              </strong>
            </div>
          </div>

          <div className={orderStyles.card}>
            <h2 className={orderStyles.sectionTitle}>Sales by Ticket Tier</h2>
            {stats.byTicketType.length === 0 ? (
              <p className={orderStyles.muted}>No ticket tiers configured.</p>
            ) : (
              <div className={checkinStyles.tableWrap}>
                <table className={checkinStyles.table}>
                  <thead>
                    <tr>
                      <th>Ticket Type</th>
                      <th>Sold</th>
                      <th>Capacity</th>
                      <th>Fill Rate</th>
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
                          <td className={orderStyles.mono}>{tier.sold}</td>
                          <td className={orderStyles.mono}>{tier.quantity}</td>
                          <td className={orderStyles.mono}>{pct}%</td>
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
        <div className={orderStyles.card}>Loading event statistics…</div>
      )}

      <div className={orderStyles.card}>
        <div>
          <h2 className={orderStyles.sectionTitle}>
            Buyers &amp; Check-in List ({meta?.total ?? buyers.length})
          </h2>
          <p className={orderStyles.helperText}>
            One row per issued ticket, ordered alphabetically by attendee name.
          </p>
        </div>

        {buyersQuery.isError ? (
          <AuthBanner
            tone="error"
            message={parseApiError(buyersQuery.error).message}
          />
        ) : buyersQuery.isLoading ? (
          <p className={orderStyles.muted}>Loading buyers list…</p>
        ) : buyers.length === 0 ? (
          <p className={orderStyles.muted}>
            No tickets have been issued for this event yet.
          </p>
        ) : (
          <div className={checkinStyles.tableWrap}>
            <table className={checkinStyles.table}>
              <thead>
                <tr>
                  <th>Attendee</th>
                  <th>Ticket Type</th>
                  <th>Purchaser</th>
                  <th>Status</th>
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
                      <span className={ticketBadgeClass(row.status)}>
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
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className={orderStyles.helperText}>
              Page {meta.page} of {totalPages} ({meta.total} tickets)
            </span>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                type="button"
                className={orderStyles.secondaryBtn}
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </button>
              <button
                type="button"
                className={orderStyles.secondaryBtn}
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
