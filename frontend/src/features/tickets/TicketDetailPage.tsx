import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { formatTicketStatus } from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import {
  formatEventDateRange,
  formatEventDateTime,
} from '../events/events.formatters';
import styles from '../orders/Orders.module.css';
import { QrCodeCanvas } from './QrCodeCanvas';
import { fetchMyTicket } from './tickets.api';

export function TicketDetailPage() {
  const { ticketId = '' } = useParams();

  const ticketQuery = useQuery({
    queryKey: ['tickets', 'detail', ticketId],
    queryFn: () => fetchMyTicket(ticketId),
    enabled: Boolean(ticketId),
    retry: false,
  });

  if (ticketQuery.isLoading) {
    return <div className={styles.card}>Loading ticket…</div>;
  }

  if (ticketQuery.isError || !ticketQuery.data) {
    return (
      <section className={styles.page}>
        <Link to="/tickets" className={styles.backLink}>
          ← Back to My Tickets
        </Link>
        <AuthBanner
          tone="error"
          title="Ticket Not Found"
          message={
            ticketQuery.error
              ? parseApiError(ticketQuery.error).message
              : 'Ticket not found.'
          }
        />
      </section>
    );
  }

  const ticket = ticketQuery.data;

  return (
    <section className={styles.page}>
      <Link to="/tickets" className={styles.backLink}>
        ← Back to My Tickets
      </Link>

      <div className={styles.layoutGrid}>
        <div className={styles.card}>
          <div className={styles.headerRow}>
            <div>
              <span className={styles.kicker}>{ticket.ticketTypeName}</span>
              <h1 className={styles.title}>{ticket.eventTitle}</h1>
              <p className={styles.mono}>{ticket.id}</p>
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
          </div>

          {ticket.eventStatus === 'CANCELLED' ? (
            <AuthBanner
              tone="error"
              title="Event Cancelled"
              message="This event was cancelled by the organizer. Contact the organizer regarding manual refunds."
            />
          ) : null}

          <dl className={styles.dl}>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Attendee name</dt>
              <dd>
                <strong>{ticket.attendeeName}</strong>
              </dd>
            </div>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Event schedule</dt>
              <dd>
                {formatEventDateRange(ticket.eventStartTime, ticket.eventEndTime)}
              </dd>
            </div>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Venue</dt>
              <dd>{ticket.venue}</dd>
            </div>
            <div className={styles.dlRow}>
              <dt className={styles.muted}>Issued at</dt>
              <dd className={styles.mono}>
                {formatEventDateTime(ticket.createdAt)}
              </dd>
            </div>
            {ticket.checkedInAt ? (
              <div className={styles.dlRow}>
                <dt className={styles.muted}>Checked in at</dt>
                <dd className={styles.mono}>
                  {formatEventDateTime(ticket.checkedInAt)}
                </dd>
              </div>
            ) : null}
          </dl>

          <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
            <Link
              to={`/orders/${ticket.orderId}`}
              className={styles.secondaryBtn}
            >
              View Order Details
            </Link>
            <Link
              to={`/support?orderId=${ticket.orderId}&title=${encodeURIComponent(ticket.eventTitle)}`}
              className={styles.secondaryBtn}
            >
              Contact Organizer
            </Link>
            {ticket.eventStatus === 'PUBLISHED' ? (
              <Link
                to={`/events/${ticket.eventId}`}
                className={styles.secondaryBtn}
              >
                Event Page
              </Link>
            ) : null}
          </div>
        </div>

        <aside
          className={styles.summaryCard}
          style={{ alignItems: 'center', textAlign: 'center' }}
        >
          <h2 className={styles.sectionTitle}>Gate Entry QR</h2>
          {ticket.status === 'ISSUED' && ticket.qrValue ? (
            <>
              <QrCodeCanvas
                value={ticket.qrValue}
                size={230}
                alt={`Entry QR for ${ticket.attendeeName}`}
              />
              <p className={styles.helperText}>
                Present this QR code and your student ID at check-in.
              </p>
            </>
          ) : (
            <p className={styles.muted}>
              {ticket.status === 'CHECKED_IN'
                ? 'This pass has already been checked in.'
                : 'This pass was voided and cannot be used for entry.'}
            </p>
          )}
        </aside>
      </div>
    </section>
  );
}
