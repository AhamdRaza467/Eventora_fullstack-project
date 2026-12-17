import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { formatTicketStatus } from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import {
  formatEventDateRange,
  formatEventDateTime,
} from '../events/events.formatters';
import afterhours from '../../styles/Afterhours.module.css';
import styles from './CustomerTickets.module.css';
import { QrCodeCanvas } from './QrCodeCanvas';
import { fetchMyTicket } from './tickets.api';
import { TicketExportActions } from './TicketExportActions';

export function TicketDetailPage() {
  const { ticketId = '' } = useParams();

  const ticketQuery = useQuery({
    queryKey: ['tickets', 'detail', ticketId],
    queryFn: () => fetchMyTicket(ticketId),
    enabled: Boolean(ticketId),
    retry: false,
  });

  if (ticketQuery.isLoading) {
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
        <div className={`${styles.card} ${styles.stateCard}`} role="status">
          Loading ticket…
        </div>
      </section>
    );
  }

  if (ticketQuery.isError || !ticketQuery.data) {
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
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
    <section className={`${afterhours.theme} ${styles.page}`}>
      <Link to="/tickets" className={styles.backLink}>
        ← Back to My Tickets
      </Link>

      <header className={styles.detailHeading}>
        <div>
          <span className={styles.kicker}>{ticket.ticketTypeName}</span>
          <h1 className={styles.title}>{ticket.eventTitle}</h1>
          <p className={styles.ticketReference}>
            <span>Ticket reference</span>
            <span className={styles.mono}>{ticket.id}</span>
          </p>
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

      {ticket.eventStatus === 'CANCELLED' ? (
        <AuthBanner
          tone="error"
          title="Event Cancelled"
          message="This event was cancelled by the organizer. Contact the organizer regarding manual refunds."
        />
      ) : null}

      <div className={styles.layoutGrid}>
        <div className={styles.card}>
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
                {formatEventDateRange(
                  ticket.eventStartTime,
                  ticket.eventEndTime,
                )}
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

          <div className={styles.detailActions}>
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
          className={`${styles.card} ${styles.qrPanel}`}
          aria-labelledby="ticket-entry-qr"
        >
          <h2 id="ticket-entry-qr" className={styles.sectionTitle}>
            Gate Entry QR
          </h2>
          {ticket.status === 'ISSUED' && ticket.qrValue ? (
            <>
              <div className={styles.qrFrame}>
                <QrCodeCanvas
                  value={ticket.qrValue}
                  size={230}
                  alt={`Entry QR for ${ticket.attendeeName}`}
                />
              </div>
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
      <TicketExportActions
        key={ticket.id}
        ticketId={ticket.id}
        status={ticket.status}
      />
    </section>
  );
}
