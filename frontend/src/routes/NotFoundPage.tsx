import { Link } from 'react-router-dom';
import styles from './HomePage.module.css';

export function NotFoundPage() {
  return (
    <section className={styles.page}>
      <div className={styles.emptyCard}>
        <span className={styles.kicker}>404 · PAGE NOT FOUND</span>
        <h1 className={styles.heroTitle}>We couldn&apos;t find that page</h1>
        <p className={styles.heroSubtitle}>
          The link you followed may have been mistyped, moved, or is no longer
          available.
        </p>
        <div className={styles.actions}>
          <Link to="/" className={styles.primaryBtn}>
            Back to Home
          </Link>
          <Link to="/events" className={styles.secondaryBtn}>
            Explore Events →
          </Link>
        </div>
      </div>
    </section>
  );
}
