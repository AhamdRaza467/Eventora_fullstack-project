import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/auth-context';
import { NotificationBell } from '../features/notifications/NotificationBell';
import styles from './Layout.module.css';

interface LayoutProps {
  children: ReactNode;
}

export function Layout({ children }: LayoutProps) {
  const navigate = useNavigate();
  const { status, user, logout, isLoggingOut } = useAuth();

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <div className={styles.brandGroup}>
            <Link to="/" className={styles.brand}>
              Eventora
            </Link>
            <nav aria-label="Primary navigation" className={styles.nav}>
              <Link to="/" className={styles.navLink}>
                Home
              </Link>
              <Link to="/events" className={styles.navLink}>
                Events
              </Link>
              {status === 'authenticated' ? (
                <>
                  <Link to="/account" className={styles.navLink}>
                    Account
                  </Link>
                  <Link to="/orders" className={styles.navLink}>
                    My Orders
                  </Link>
                  <Link to="/organizations" className={styles.navLink}>
                    Organizations
                  </Link>
                  {user?.isSuperAdmin ? (
                    <Link to="/admin/organizations" className={styles.navLink}>
                      Super Admin
                    </Link>
                  ) : null}
                </>
              ) : null}
            </nav>
          </div>

          <div className={styles.authControls}>
            {status === 'loading' ? (
              <span className={styles.sessionBadge}>Checking session…</span>
            ) : status === 'authenticated' && user ? (
              <>
                <NotificationBell />
                <Link to="/account" className={styles.userPill}>
                  <span className={styles.userName}>{user.name}</span>
                  {user.isSuperAdmin ? (
                    <span className={styles.roleTag}>SUPER ADMIN</span>
                  ) : null}
                </Link>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  disabled={isLoggingOut}
                  className={styles.ghostButton}
                >
                  {isLoggingOut ? 'Signing out…' : 'Sign out'}
                </button>
              </>
            ) : (
              <>
                <Link to="/login" className={styles.ghostButton}>
                  Sign in
                </Link>
                <Link to="/register" className={styles.primaryLink}>
                  Create account
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className={styles.main}>{children}</main>

      <footer className={styles.footer}>
        <span>© 2026 Eventora · Secure Event Ticketing &amp; Verification</span>
      </footer>
    </div>
  );
}
