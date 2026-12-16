import { Link } from 'react-router-dom';
import afterhours from '../styles/Afterhours.module.css';
import styles from '../components/UtilityStates.module.css';

export function NotFoundPage() {
  return (
    <section
      className={`${afterhours.theme} ${styles.page}`}
      aria-labelledby="not-found-title"
    >
      <div className={styles.notFoundPanel}>
        <div className={styles.content}>
          <span className={styles.kicker}>404 · PAGE NOT FOUND</span>
          <h1 id="not-found-title" className={styles.title}>
            We couldn&apos;t find that page
          </h1>
          <p className={styles.description}>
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
        <div className={styles.notFoundArtwork} aria-hidden="true">
          <span className={styles.brandMark}>✳</span>
          <span className={styles.errorNumber}>404</span>
          <span className={styles.artworkLabel}>A LITTLE OFF THE MAP</span>
        </div>
      </div>
    </section>
  );
}
