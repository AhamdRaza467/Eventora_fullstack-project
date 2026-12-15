import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import afterhours from '../../../styles/Afterhours.module.css';
import styles from './Auth.module.css';

interface AuthShellProps {
  tagline?: string;
  footerLabel: string;
  children: ReactNode;
}

export function AuthShell({ tagline, footerLabel, children }: AuthShellProps) {
  return (
    <div
      className={`${afterhours.theme} ${styles.authViewport} ${styles.afterhoursAuth}`}
    >
      <div className={styles.authContainer}>
        <header className={styles.brandHeader}>
          <Link to="/" className={styles.brandLink}>
            <span className={styles.brandMark} aria-hidden="true">
              ✳
            </span>
            Eventora
          </Link>
          <Link to="/events" className={styles.exploreLink}>
            Explore events <span aria-hidden="true">↗</span>
          </Link>
        </header>
        <div className={styles.authLayout}>
          <aside className={styles.brandPanel} aria-label="Welcome to Eventora">
            <span className={styles.panelEyebrow}>
              MAKE ROOM FOR A GOOD TIME
            </span>
            <p className={styles.panelTitle}>
              Good plans.
              <br />
              <span>Start here.</span>
            </p>
            <p className={styles.panelDescription}>
              Discover something worth showing up for. Your next event starts
              with Eventora.
            </p>
            <span className={styles.panelMark} aria-hidden="true">
              ✳
            </span>
          </aside>
          <div className={styles.formColumn}>
            {tagline ? <p className={styles.brandTagline}>{tagline}</p> : null}
            {children}
          </div>
        </div>
      </div>

      <footer className={styles.authFooter}>
        <span>© 2026 Eventora · {footerLabel}</span>
      </footer>
    </div>
  );
}
