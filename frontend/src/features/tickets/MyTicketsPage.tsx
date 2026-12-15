import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { formatTicketStatus } from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import { formatEventDateRange } from '../events/events.formatters';
import afterhours from '../../styles/Afterhours.module.css';
import styles from './CustomerTickets.module.css';
import { QrCodeCanvas } from './QrCodeCanvas';
import { fetchMyTickets } from './tickets.api';
import type { TicketStatus } from './tickets.types';

const STATUS_TABS: Array<{ label: string; value: TicketStatus | '' }> = [
  { label: 'All Tickets', value: '' },
  { label: 'Issued', value: 'ISSUED' },
  { label: 'Checked In', value: 'CHECKED_IN' },
  { label: 'Voided', value: 'VOIDED' },
];

export function MyTicketsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const eventIdFilter = searchParams.get('eventId') ?? '';
  const [statusFilter, setStatusFilter] = useState<TicketStatus | ''>('');
  const [page, setPage] = useState(1);

  const ticketsQuery = useQuery({
    queryKey: ['tickets', 'mine', statusFilter, eventIdFilter, page],
    queryFn: () =>
      fetchMyTickets({
        status: statusFilter || undefined,
        eventId: eventIdFilter || undefined,
        page,
        limit: 20,
      }),
    retry: false,
  });

  const tickets = ticketsQuery.data?.items ?? [];
  const meta = ticketsQuery.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.limit)) : 1;

  return (
    <section className={`${afterhours.theme} ${styles.page}`}>
      <header className={styles.hero}>
        <div>
          <span className={styles.kicker}>MY TICKETS</span>
          <h1 className={styles.title}>Event Entry Passes</h1>
          <p className={styles.subtitle}>
            Present your active QR pass at the event gate for verification.
          </p>
        </div>
        <div className={styles.headerActions}>
          {eventIdFilter ? (
            <button
              type="button"
              onClick={() => setSearchParams({})}
              className={styles.secondaryBtn}
            >
              Show All Events
            </button>
          ) : null}
          <Link to="/orders" className={styles.secondaryBtn}>
            My Orders
          </Link>
          <Link to="/events" className={styles.primaryBtn}>
            Explore Events
          </Link>
        </div>
      </header>

      <div
        className={styles.filterRow}
        role="group"
        aria-label="Filter tickets by status"
      >
        {STATUS_TABS.map((tab) => (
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

      {ticketsQuery.isError ? (
        <AuthBanner
          tone="error"
          title="Unable to Load Tickets"
          message={parseApiError(ticketsQuery.error).message}
        />
      ) : ticketsQuery.isLoading ? (
        <div className={`${styles.card} ${styles.stateCard}`} role="status">
          Loading your tickets…
        </div>
      ) : tickets.length === 0 ? (
        <div className={`${styles.card} ${styles.stateCard}`} role="status">
          <span className={styles.stateMark} aria-hidden="true">
            ✳
          </span>
          <h2 className={styles.sectionTitle}>No Tickets Yet</h2>
          <p className={styles.muted}>
            {statusFilter
              ? `You have no tickets with "${formatTicketStatus(statusFilter)}" status.`
              : 'Completed orders automatically issue digital QR tickets here.'}
          </p>
        </div>
      ) : (
        <>
          <div className={styles.ticketGrid}>
            {tickets.map((ticket) => (
              <article key={ticket.id} className={styles.ticketCard}>
                <header className={styles.ticketHeader}>
                  <div>
                    <span className={styles.ticketType}>
                      {ticket.ticketTypeName}
                    </span>
                    <h2 className={styles.sectionTitle}>{ticket.eventTitle}</h2>
                  </div>
                  <span
                    className={
                      ticket.status === 'ISSUED'
                        ? styles.badgePaid
                        : ticket.status === 'CHECKED_IN'
                          ? styles.badgeReview
                          : styles.badgeExpired
                    }
                  >
                    {formatTicketStatus(ticket.status)}
                  </span>
                </header>

                <div className={styles.ticketBody}>
                  <div className={styles.ticketFacts}>
                    <div className={styles.attendee}>
                      <strong>Attendee:</strong> {ticket.attendeeName}
                    </div>
                    <div className={styles.helperText}>
                      {formatEventDateRange(
                        ticket.eventStartTime,
                        ticket.eventEndTime,
                      )}{' '}
                      · {ticket.venue}
                    </div>
                  </div>

                  {ticket.eventStatus === 'CANCELLED' ? (
                    <AuthBanner
                      tone="error"
                      message="This event was cancelled by the organizer."
                    />
                  ) : null}

                  {ticket.status === 'ISSUED' && ticket.qrValue ? (
                    <div className={styles.ticketAdmission}>
                      <div className={styles.qrFrame}>
                        <QrCodeCanvas
                          value={ticket.qrValue}
                          size={168}
                          alt={`QR pass for ${ticket.attendeeName}`}
                        />
                      </div>
                      <span className={styles.helperText}>
                        Gate Entry Credential
                      </span>
                    </div>
                  ) : (
                    <p className={styles.helperText}>
                      {ticket.status === 'CHECKED_IN'
                        ? 'Already checked in — QR pass retired.'
                        : 'Voided ticket — QR pass disabled.'}
                    </p>
                  )}
                </div>
                <div className={styles.ticketActions}>
                  <Link
                    to={`/orders/${ticket.orderId}`}
                    className={styles.secondaryBtn}
                  >
                    Order Details
                  </Link>
                  <Link
                    to={`/tickets/${ticket.id}`}
                    className={styles.primaryBtn}
                  >
                    Full Pass →
                  </Link>
                </div>
              </article>
            ))}
          </div>

          {meta && meta.total > meta.limit ? (
            <div className={styles.pagination}>
              <span className={styles.helperText}>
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
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
