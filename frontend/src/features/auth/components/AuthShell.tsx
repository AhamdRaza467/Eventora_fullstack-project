import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import styles from './Auth.module.css';

interface AuthShellProps {
  tagline?: string;
  footerLabel: string;
  children: ReactNode;
}

export function AuthShell({ tagline, footerLabel, children }: AuthShellProps) {
  return (
    <div className={styles.authViewport}>
      <div className={styles.authContainer}>
        <div className={styles.brandHeader}>
          <Link to="/" className={styles.brandLink}>
            Eventora
          </Link>
          {tagline ? <p className={styles.brandTagline}>{tagline}</p> : null}
        </div>
        {children}
      </div>

      <footer className={styles.authFooter}>
        <span>© 2026 Eventora · {footerLabel}</span>
      </footer>
    </div>
  );
}
