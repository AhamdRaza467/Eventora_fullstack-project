import { useState } from "react";
import { Link } from "react-router-dom";
import {
  EVENT_CATEGORY_LABELS,
  formatEventDateRange,
  formatPricePkr,
} from "../features/events/events.formatters";
import type { PublicEventListItem } from "../features/events/events.types";
import styles from "./HomePage.module.css";

export function HomeEventCard({ event }: { event: PublicEventListItem }) {
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const category = EVENT_CATEGORY_LABELS[event.category] ?? event.category;
  const showImage = Boolean(
    event.coverImageUrl && failedImageUrl !== event.coverImageUrl,
  );

  return (
    <article className={styles.eventCard}>
      <div className={styles.eventMedia}>
        {showImage ? (
          <img
            src={event.coverImageUrl!}
            alt={event.title}
            width={480}
            height={320}
            loading="lazy"
            decoding="async"
            onError={() => setFailedImageUrl(event.coverImageUrl)}
          />
        ) : (
          <div className={styles.eventFallback}>
            <span className={styles.fallbackMark} aria-hidden="true">
              ✳
            </span>
            <span className={styles.fallbackCategory}>{category}</span>
          </div>
        )}
      </div>
      <div className={styles.eventBody}>
        <span className={styles.eventCategory}>{category}</span>
        <h3 className={styles.eventTitle}>
          <Link to={`/events/${event.id}`}>{event.title}</Link>
        </h3>
        <p className={styles.eventMeta}>
          {formatEventDateRange(event.startTime, event.endTime)} · PKT
        </p>
        <p className={styles.eventMeta}>{event.venue}</p>
        <p className={styles.eventHost}>
          Hosted by{" "}
          <Link to={`/o/${event.organization.slug}`}>
            {event.organization.name}
          </Link>
        </p>
      </div>
      <div className={styles.eventFooter}>
        <span className={styles.eventPrice}>
          <span>From</span>
          <strong>{formatPricePkr(event.fromPricePaisa)}</strong>
        </span>
        <Link to={`/events/${event.id}`} className={styles.primaryBtn}>
          View details <span aria-hidden="true">↗</span>
        </Link>
      </div>
    </article>
  );
}
