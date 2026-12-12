import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { AuthBanner } from '../auth/components/AuthBanner';
import { fetchPublicEventDetails } from './events.api';
import {
  EVENT_CATEGORY_LABELS,
  formatEventDateRange,
  formatEventDateTime,
  formatPricePkr,
} from './events.formatters';
import styles from './Events.module.css';
import type { PublicTicketType } from './events.types';

function describeTicketAvailability(
  tier: PublicTicketType,
  nowMs: number,
): string {
  if (tier.available <= 0) {
    return 'Sold out';
  }
  if (tier.salesStartAt && new Date(tier.salesStartAt).getTime() > nowMs) {
    return `Sales open ${formatEventDateTime(tier.salesStartAt)}`;
  }
  if (tier.salesEndAt && new Date(tier.salesEndAt).getTime() <= nowMs) {
    return 'Sales closed';
  }
  return `${tier.available} available`;
}

export function PublicEventDetailPage() {
  const { eventId = '' } = useParams();
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const detailQuery = useQuery({
    queryKey: ['events', 'public', 'detail', eventId],
    queryFn: () => fetchPublicEventDetails(eventId),
    enabled: Boolean(eventId),
    retry: false,
  });

  if (detailQuery.isLoading) {
    return <div className={styles.card}>Loading event details…</div>;
  }

  if (detailQuery.isError) {
    return (
      <section className={styles.page}>
        <Link to="/events" className={styles.backLink}>
          ← Back to Events
        </Link>
        <AuthBanner
          tone="error"
          title="Event Unavailable"
          message={parseApiError(detailQuery.error).message}
        />
      </section>
    );
  }

  const event = detailQuery.data;
  if (!event) {
    return null;
  }

  const hasEnded = new Date(event.endTime).getTime() <= nowMs;
  const anyTierOpen =
    !hasEnded &&
    event.ticketTypes.some(
      (tier) =>
        tier.available > 0 &&
        (!tier.salesStartAt ||
          new Date(tier.salesStartAt).getTime() <= nowMs) &&
        (!tier.salesEndAt || new Date(tier.salesEndAt).getTime() > nowMs),
    );

  return (
    <section className={styles.page}>
      <Link to="/events" className={styles.backLink}>
        ← Back to Events
      </Link>

      {event.coverImageUrl ? (
        <img
          src={event.coverImageUrl}
          alt={event.title}
          className={styles.heroCover}
        />
      ) : null}

      <div className={styles.detailLayout}>
        <div className={styles.card}>
          <div className={styles.badgeRow}>
            <span className={styles.badgeCategory}>
              {EVENT_CATEGORY_LABELS[event.category] ?? event.category}
            </span>
            {hasEnded ? (
              <span className={styles.badgeCancelled}>Event Ended</span>
            ) : null}
          </div>

          <h1 className={styles.title}>{event.title}</h1>

          <p className={styles.muted}>
            Organized by{' '}
            <Link to={`/o/${event.organization.slug}`}>
              <strong>{event.organization.name}</strong>
            </Link>{' '}
            ·{' '}
            <Link
              to={`/support?organizationId=${event.organization.id}&title=${encodeURIComponent(event.organization.name)}`}
            >
              Contact Organizer
            </Link>
          </p>

          <div
            style={{
              display: 'grid',
              gap: '0.5rem',
              padding: '0.9rem 1rem',
              backgroundColor: 'var(--surface-warm)',
              borderRadius: 'var(--radius)',
              border: '1px solid var(--outline-variant)',
            }}
          >
            <div>
              <strong>Schedule:</strong>{' '}
              {formatEventDateRange(event.startTime, event.endTime)}
            </div>
            <div>
              <strong>Venue:</strong> {event.venue}
            </div>
            <div>
              <strong>Venue Capacity:</strong>{' '}
              <span className={styles.mono}>{event.capacity} attendees</span>
            </div>
          </div>

          <div>
            <h2 className={styles.sectionTitle}>About This Event</h2>
            <p
              className={styles.muted}
              style={{ marginTop: '0.5rem', whiteSpace: 'pre-wrap' }}
            >
              {event.description}
            </p>
          </div>
        </div>

        <aside className={styles.card}>
          <div>
            <span className={styles.kicker}>TICKET TIERS</span>
            <h2 className={styles.sectionTitle} style={{ marginTop: '0.25rem' }}>
              Available Passes
            </h2>
            <p className={styles.priceHighlight} style={{ marginTop: '0.35rem' }}>
              Starting from {formatPricePkr(event.fromPricePaisa)}
            </p>
          </div>

          {event.ticketTypes.length === 0 ? (
            <p className={styles.muted}>No ticket types listed.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {event.ticketTypes.map((tier) => {
                const salesOpen =
                  !hasEnded &&
                  tier.available > 0 &&
                  (!tier.salesStartAt ||
                    new Date(tier.salesStartAt).getTime() <= nowMs) &&
                  (!tier.salesEndAt ||
                    new Date(tier.salesEndAt).getTime() > nowMs);

                return (
                  <div key={tier.id} className={styles.ticketTierCard}>
                    <div className={styles.headerRow}>
                      <strong>{tier.name}</strong>
                      <span className={styles.priceHighlight}>
                        {formatPricePkr(tier.pricePaisa)}
                      </span>
                    </div>
                    <span className={styles.helperText}>
                      {describeTicketAvailability(tier, nowMs)}
                    </span>
                    {tier.salesStartAt || tier.salesEndAt ? (
                      <span className={styles.helperText}>
                        Window:{' '}
                        {tier.salesStartAt
                          ? formatEventDateTime(tier.salesStartAt)
                          : 'Open now'}{' '}
                        to{' '}
                        {tier.salesEndAt
                          ? formatEventDateTime(tier.salesEndAt)
                          : 'Event start'}
                      </span>
                    ) : null}
                    {salesOpen ? (
                      <div style={{ marginTop: '0.35rem' }}>
                        <Link
                          to={`/events/${event.id}/checkout?ticketTypeId=${tier.id}`}
                          className={styles.primaryBtn}
                        >
                          Select &amp; Checkout →
                        </Link>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}

          <p className={styles.helperText}>
            {anyTierOpen
              ? 'Select an available ticket tier above to enter attendee names and create your checkout order.'
              : hasEnded
                ? 'This event has ended and ticket checkout is closed.'
                : 'Ticket sales are currently unavailable or sold out for this event.'}
          </p>
        </aside>
      </div>
    </section>
  );
}
