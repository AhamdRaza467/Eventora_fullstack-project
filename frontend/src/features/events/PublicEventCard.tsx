import { Link } from 'react-router-dom';
import {
  EVENT_CATEGORY_LABELS,
  formatEventDateRange,
  formatPricePkr,
} from './events.formatters';
import styles from './PublicDiscovery.module.css';
import { PublicEventMedia } from './PublicEventMedia';
import type { PublicEventListItem } from './events.types';

interface PublicEventCardProps {
  event: PublicEventListItem;
  showOrganizationLink?: boolean;
}

export function PublicEventCard({
  event,
  showOrganizationLink = true,
}: PublicEventCardProps) {
  const categoryLabel = EVENT_CATEGORY_LABELS[event.category] ?? event.category;

  return (
    <article className={styles.eventCard}>
      <div>
        <PublicEventMedia
          imageUrl={event.coverImageUrl}
          title={event.title}
          category={event.category}
        />

        <div className={styles.eventCardBody}>
          <span className={styles.badgeCategory}>{categoryLabel}</span>

          <h3 className={styles.eventTitle}>
            <Link to={`/events/${event.id}`} className={styles.eventTitleLink}>
              {event.title}
            </Link>
          </h3>

          <p className={styles.helperText}>
            {formatEventDateRange(event.startTime, event.endTime)} · PKT
          </p>
          <p className={styles.muted}>{event.venue}</p>

          {showOrganizationLink ? (
            <p className={`${styles.helperText} ${styles.eventHost}`}>
              Hosted by{' '}
              <Link to={`/o/${event.organization.slug}`}>
                {event.organization.name}
              </Link>
            </p>
          ) : null}
        </div>
      </div>

      <div className={styles.eventCardFooter}>
        <span className={styles.cardPrice}>
          <span>From</span>
          <strong className={styles.priceHighlight}>
            {formatPricePkr(event.fromPricePaisa)}
          </strong>
        </span>
        <Link to={`/events/${event.id}`} className={styles.primaryBtn}>
          View details <span aria-hidden="true">↗</span>
        </Link>
      </div>
    </article>
  );
}
