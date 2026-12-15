import styles from './OrganizationManagement.module.css';

/** Presentation only: placeholders never stand in for organization records. */
export function OrganizationLoading({ message }: { message: string }) {
  return (
    <div className={styles.loading} role="status" aria-live="polite">
      <span className={styles.srOnly}>{message}</span>
      <div className={styles.skeletonLines} aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}
