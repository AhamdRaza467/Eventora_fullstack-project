import styles from './EventOperations.module.css';

/** Shared skeleton presentation; no order, buyer, or financial values. */
export function EventOperationsLoading({
  message,
  variant = 'table',
}: {
  message: string;
  variant?: 'table' | 'stats';
}) {
  return (
    <div className={styles.loading} role="status" aria-live="polite">
      <p className={styles.helperText}>{message}</p>
      <div
        className={variant === 'stats' ? styles.statsGrid : undefined}
        aria-hidden="true"
      >
        {Array.from({ length: variant === 'stats' ? 4 : 3 }, (_, index) => (
          <div
            key={index}
            className={
              variant === 'stats' ? styles.summaryCard : styles.skeletonRow
            }
          >
            <div className={styles.skeletonLines}>
              <span />
              <span />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
