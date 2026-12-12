import { Link } from 'react-router-dom';
import {
  EVENT_CATEGORY_LABELS,
  formatEventDateRange,
  formatPricePkr,
} from './events.formatters';
import styles from './Events.module.css';
import type { PublicEventListItem } from './events.types';

interface PublicEventCardProps {
  event: PublicEventListItem;
  showOrganizationLink?: boolean;
}

export function PublicEventCard({
  event,
  showOrganizationLink = true,
}: PublicEventCardProps) {
  const categoryLabel =
    EVENT_CATEGORY_LABELS[event.category] ?? event.category;

  return (
    <article className={styles.eventCard}>
      <div>
        {event.coverImageUrl ? (
          <img
            src={event.coverImageUrl}
            alt={event.title}
            className={styles.coverMedia}
            loading="lazy"
          />
        ) : (
          <div className={styles.coverFallback}>
            <span className={styles.badgeCategory}>{categoryLabel}</span>
            <span className={styles.mono}>{event.organization.name}</span>
          </div>
        )}

        <div className={styles.eventCardBody}>
          {event.coverImageUrl ? (
            <span className={styles.badgeCategory}>{categoryLabel}</span>
          ) : null}

          <h3 className={styles.eventTitle}>
            <Link to={`/events/${event.id}`} className={styles.eventTitleLink}>
              {event.title}
            </Link>
          </h3>

          <p className={styles.helperText}>
            {formatEventDateRange(event.startTime, event.endTime)}
          </p>
          <p className={styles.muted}>{event.venue}</p>

          {showOrganizationLink ? (
            <p className={styles.helperText}>
              Hosted by{' '}
              <Link to={`/o/${event.organization.slug}`}>
                {event.organization.name}
              </Link>
            </p>
          ) : null}
        </div>
      </div>

      <div className={styles.eventCardFooter}>
        <span className={styles.priceHighlight}>
          From {formatPricePkr(event.fromPricePaisa)}
        </span>
        <Link to={`/events/${event.id}`} className={styles.secondaryBtn}>
          View Details
        </Link>
      </div>
    </article>
  );
}
