import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { getHealthStatus } from '../api/health.api';
import { useAuth } from '../features/auth/auth-context';
import styles from '../features/auth/pages/AccountPage.module.css';

export function HomePage() {
  const { status, user } = useAuth();

  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: getHealthStatus,
    retry: false,
  });

  const healthLabel = healthQuery.isLoading
    ? 'Checking…'
    : healthQuery.isError
      ? 'Offline (start backend on port 3000)'
      : healthQuery.data?.status ?? 'unknown';

  return (
    <section className={styles.page}>
      <div className={styles.hero}>
        <div>
          <span className={styles.kicker}>EVENTORA · CAMPUS &amp; TECH TICKETING</span>
          <h1 className={styles.title}>
            Curated events, verified access &amp; instant QR tickets.
          </h1>
          <p className={styles.subtitle}>
            One Eventora account lets you discover campus and community events,
            manage organizations, and scan attendee QR tickets at the gate.
          </p>
        </div>

        <div className={styles.actions}>
          <Link to="/events" className={styles.primaryBtn}>
            Explore Events →
          </Link>
          {status === 'authenticated' && user ? (
            <>
              <Link to="/account" className={styles.secondaryBtn}>
                Open Account ({user.name})
              </Link>
              <Link to="/organizations" className={styles.secondaryBtn}>
                My Organizations
              </Link>
            </>
          ) : (
            <>
              <Link to="/login" className={styles.secondaryBtn}>
                Sign in
              </Link>
              <Link to="/register" className={styles.secondaryBtn}>
                Create account
              </Link>
            </>
          )}
        </div>
      </div>

      <div className={styles.grid}>
        <article className={styles.card}>
          <h2 className={styles.cardHeading}>Platform Status</h2>
          <dl className={styles.dl}>
            <div className={styles.row}>
              <dt className={styles.dt}>Session state</dt>
              <dd className={`${styles.dd} ${styles.mono}`}>{status}</dd>
            </div>
            <div className={styles.row}>
              <dt className={styles.dt}>API service</dt>
              <dd className={`${styles.dd} ${styles.mono}`}>{healthLabel}</dd>
            </div>
          </dl>
        </article>

        <article className={styles.card}>
          <h2 className={styles.cardHeading}>Account &amp; Organizations</h2>
          <div className={styles.actions}>
            {status === 'authenticated' ? (
              <>
                <Link to="/orders" className={styles.secondaryBtn}>
                  My Orders
                </Link>
                <Link to="/organizations/new" className={styles.secondaryBtn}>
                  Create Organization
                </Link>
                <Link to="/notifications" className={styles.secondaryBtn}>
                  Notifications
                </Link>
                {user?.isSuperAdmin ? (
                  <Link
                    to="/admin/organizations"
                    className={styles.secondaryBtn}
                  >
                    Super Admin
                  </Link>
                ) : null}
              </>
            ) : (
              <>
                <Link to="/verify-email" className={styles.secondaryBtn}>
                  Verify Email OTP
                </Link>
                <Link to="/forgot-password" className={styles.secondaryBtn}>
                  Reset Password
                </Link>
              </>
            )}
          </div>
        </article>
      </div>
    </section>
  );
}
