import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { formatUserStatus } from '../../../utils/status-labels';
import { fetchCurrentUser } from '../auth.api';
import { useAuth } from '../auth-context';
import { parseApiError } from '../auth-errors';
import { AuthBanner } from '../components/AuthBanner';
import styles from './AccountPage.module.css';

export function AccountPage() {
  const navigate = useNavigate();
  const { user, logout, isLoggingOut } = useAuth();
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const meQuery = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: fetchCurrentUser,
    initialData: user ?? undefined,
    retry: false,
  });

  const profile = meQuery.data ?? user;

  async function handleVerifySession() {
    setRefreshError(null);
    const res = await meQuery.refetch();
    if (res.error) {
      setRefreshError(parseApiError(res.error).message);
    }
  }

  async function handleSignOut() {
    await logout();
    navigate('/login', { replace: true, state: null });
  }

  return (
    <section className={styles.page}>
      <div className={styles.hero}>
        <div>
          <span className={styles.kicker}>MY ACCOUNT</span>
          <h1 className={styles.title}>
            Welcome{profile ? `, ${profile.name}` : ''}
          </h1>
          <p className={styles.subtitle}>
            Manage your Eventora profile, event workspaces, and account access
            in one place.
          </p>
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={() => void handleVerifySession()}
            disabled={meQuery.isFetching || isLoggingOut}
          >
            {meQuery.isFetching ? 'Refreshing…' : 'Refresh Profile'}
          </button>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => void handleSignOut()}
            disabled={isLoggingOut}
          >
            {isLoggingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </div>

      {refreshError ? (
        <AuthBanner tone="error" message={refreshError} />
      ) : null}

      <div className={styles.grid}>
        <article className={styles.card}>
          <h2 className={styles.cardHeading}>Profile Summary</h2>
          {profile ? (
            <dl className={styles.dl}>
              <div className={styles.row}>
                <dt className={styles.dt}>Full name</dt>
                <dd className={styles.dd}>{profile.name}</dd>
              </div>
              <div className={styles.row}>
                <dt className={styles.dt}>Email</dt>
                <dd className={`${styles.dd} ${styles.mono}`}>{profile.email}</dd>
              </div>
              <div className={styles.row}>
                <dt className={styles.dt}>Roll number</dt>
                <dd className={`${styles.dd} ${styles.mono}`}>
                  {profile.rollNumber ?? 'Not provided'}
                </dd>
              </div>
              <div className={styles.row}>
                <dt className={styles.dt}>Account status</dt>
                <dd className={styles.dd}>
                  <span className={styles.statusPill}>
                    {formatUserStatus(profile.status)}
                  </span>
                </dd>
              </div>
              <div className={styles.row}>
                <dt className={styles.dt}>Platform role</dt>
                <dd className={styles.dd}>
                  {profile.isSuperAdmin ? 'Super Admin' : 'Standard Account'}
                </dd>
              </div>
            </dl>
          ) : null}
        </article>

        <article className={styles.card}>
          <h2 className={styles.cardHeading}>Workspaces &amp; Activity</h2>
          <p className={styles.subtitle}>
            {profile?.isSuperAdmin
              ? 'Manage your organizations, notifications, or open the Super Admin console.'
              : 'Manage your organizations, browse events, or check your notifications.'}
          </p>
          <div className={styles.actions}>
            <Link to="/organizations" className={styles.secondaryBtn}>
              My Organizations
            </Link>
            <Link to="/organizations/new" className={styles.primaryBtn}>
              Create Organization
            </Link>
            <Link to="/notifications" className={styles.secondaryBtn}>
              Notifications
            </Link>
            {profile?.isSuperAdmin ? (
              <Link to="/admin/organizations" className={styles.secondaryBtn}>
                Super Admin Console
              </Link>
            ) : null}
          </div>
        </article>
      </div>
    </section>
  );
}
