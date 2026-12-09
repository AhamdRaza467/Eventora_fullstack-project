import type { ReactNode } from 'react';
import styles from './Layout.module.css';

interface LayoutProps {
  children: ReactNode;
}

export function Layout({ children }: LayoutProps) {
  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.brand}>Eventora</div>
        <span className={styles.badge}>MVP Foundation</span>
      </header>
      <main className={styles.main}>{children}</main>
    </div>
  );
}
