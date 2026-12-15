import { useState } from 'react';
import { EVENT_CATEGORY_LABELS } from './events.formatters';
import type { EventCategory } from './events.types';
import styles from './PublicDiscovery.module.css';

interface PublicEventMediaProps {
  imageUrl: string | null;
  title: string;
  category: EventCategory;
  hero?: boolean;
}

export function PublicEventMedia({
  imageUrl,
  title,
  category,
  hero = false,
}: PublicEventMediaProps) {
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const showImage = Boolean(imageUrl && imageUrl !== failedImageUrl);

  return (
    <div className={`${styles.eventMedia} ${hero ? styles.heroMedia : ''}`}>
      {showImage ? (
        <img
          src={imageUrl!}
          alt={title}
          width={800}
          height={hero ? 450 : 500}
          loading={hero ? 'eager' : 'lazy'}
          decoding="async"
          className={styles.mediaImage}
          onError={() => setFailedImageUrl(imageUrl)}
        />
      ) : (
        <div className={styles.coverFallback}>
          <span className={styles.fallbackMark} aria-hidden="true">
            ✳
          </span>
          <span className={styles.fallbackLabel}>
            {EVENT_CATEGORY_LABELS[category] ?? category}
          </span>
        </div>
      )}
    </div>
  );
}
