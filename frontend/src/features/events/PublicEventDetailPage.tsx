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
import afterhours from '../../styles/Afterhours.module.css';
import styles from './PublicDiscovery.module.css';
import { PublicEventMedia } from './PublicEventMedia';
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
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
        <div className={`${styles.card} ${styles.stateCard}`} role="status">
          Loading event details…
        </div>
      </section>
    );
  }

  if (detailQuery.isError) {
    return (
      <section className={`${afterhours.theme} ${styles.page}`}>
        <Link to="/events" className={styles.backLink}>
          ← Back to Events
        </Link>
        <div className={styles.feedback}>
          <AuthBanner
            tone="error"
            title="Event Unavailable"
            message={parseApiError(detailQuery.error).message}
          />
        </div>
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
    <section className={`${afterhours.theme} ${styles.page}`}>
      <Link to="/events" className={styles.backLink}>
        ← Back to Events
      </Link>
      <header className={styles.eventHeading}>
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
      </header>
      <div className={styles.detailLayout}>
        <div className={styles.detailContent}>
          <PublicEventMedia
            imageUrl={event.coverImageUrl}
            title={event.title}
            category={event.category}
            hero
          />
          <div className={styles.card}>
            <dl className={styles.facts}>
              <div className={styles.fact}>
                <dt>Schedule</dt>
                <dd>
                  {formatEventDateRange(event.startTime, event.endTime)} · PKT
                </dd>
              </div>
              <div className={styles.fact}>
                <dt>Venue</dt>
                <dd>{event.venue}</dd>
              </div>
              <div className={styles.fact}>
                <dt>Venue capacity</dt>
                <dd>{event.capacity} attendees</dd>
              </div>
            </dl>
            <div>
              <h2 className={styles.sectionTitle}>About This Event</h2>
              <p className={`${styles.muted} ${styles.description}`}>
                {event.description}
              </p>
            </div>
          </div>
        </div>
        <aside
          className={`${styles.card} ${styles.ticketPanel}`}
          aria-label="Ticket options"
        >
          <div className={styles.ticketIntro}>
            <span className={styles.kicker}>TICKET TIERS</span>
            <h2 className={styles.sectionTitle}>Available Passes</h2>
            <p className={styles.priceHighlight}>
              Starting from {formatPricePkr(event.fromPricePaisa)}
            </p>
          </div>

          {event.ticketTypes.length === 0 ? (
            <p className={styles.muted}>No ticket types listed.</p>
          ) : (
            <div className={styles.tierList}>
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
                    <div className={styles.tierHeader}>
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
                      <div>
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
