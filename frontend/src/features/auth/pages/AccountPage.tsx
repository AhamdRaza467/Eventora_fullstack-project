import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { formatUserStatus } from '../../../utils/status-labels';
import { fetchCurrentUser } from '../auth.api';
import { useAuth } from '../auth-context';
import { parseApiError } from '../auth-errors';
import { AuthBanner } from '../components/AuthBanner';
import { OrganizationLoading } from '../../org-dashboard/OrganizationLoading';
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
    <section className={styles.page} aria-labelledby="account-title">
      <header className={styles.hero}>
        <div className={styles.welcome}>
          <span className={styles.avatar} aria-hidden="true">
            {profile?.name.trim().charAt(0).toLocaleUpperCase() || '✳'}
          </span>
          <div>
            <span className={styles.kicker}>MY ACCOUNT</span>
            <h1 id="account-title" className={styles.title}>
              Welcome{profile ? `, ${profile.name}` : ''}
            </h1>
            <p className={styles.subtitle}>
              Manage your Eventora profile, event workspaces, and account access
              in one place.
            </p>
          </div>
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => void handleVerifySession()}
            disabled={meQuery.isFetching || isLoggingOut}
            aria-busy={meQuery.isFetching}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              aria-hidden="true"
            >
              <path d="M20 7v5h-5M4 17v-5h5" />
              <path d="M5.5 8a7 7 0 0 1 11.7-2L20 9M4 15l2.8 3A7 7 0 0 0 18.5 16" />
            </svg>
            {meQuery.isFetching ? 'Refreshing…' : 'Refresh Profile'}
          </button>
        </div>
      </header>

      <p className={styles.refreshStatus} role="status" aria-live="polite">
        <span aria-hidden="true">{meQuery.isError ? '!' : '↻'}</span>
        {meQuery.isFetching
          ? 'Refreshing profile…'
          : meQuery.isError
            ? 'Your profile could not be refreshed.'
            : meQuery.isFetchedAfterMount
              ? 'Profile is up to date.'
              : 'Your Eventora account'}
      </p>

      {refreshError ? <AuthBanner tone="error" message={refreshError} /> : null}
      {!refreshError && meQuery.isError ? (
        <AuthBanner
          tone="error"
          message={parseApiError(meQuery.error).message}
        />
      ) : null}

      <div className={styles.grid}>
        <article
          className={styles.card}
          aria-labelledby="profile-summary-title"
          aria-busy={meQuery.isFetching}
        >
          <div className={styles.cardHeader}>
            <span className={styles.sectionIcon} aria-hidden="true">
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
              >
                <circle cx="12" cy="8" r="4" />
                <path d="M5 21v-2a7 7 0 0 1 14 0v2" />
              </svg>
            </span>
            <div>
              <h2 id="profile-summary-title" className={styles.cardHeading}>
                Profile Summary
              </h2>
              <p className={styles.helperText}>
                Your personal details and account status.
              </p>
            </div>
          </div>
          {profile ? (
            <dl className={styles.dl}>
              <div className={styles.row}>
                <dt className={styles.dt}>Full name</dt>
                <dd className={styles.dd}>{profile.name}</dd>
              </div>
              <div className={styles.row}>
                <dt className={styles.dt}>Email</dt>
                <dd className={`${styles.dd} ${styles.mono}`}>
                  {profile.email}
                </dd>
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
                  <span
                    className={styles.statusPill}
                    data-status={profile.status}
                  >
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
          ) : meQuery.isLoading ? (
            <OrganizationLoading message="Loading your profile…" />
          ) : (
            <p className={styles.helperText}>
              Your profile is unavailable. Use Refresh Profile to try again.
            </p>
          )}
        </article>

        <div className={styles.sideColumn}>
          <article className={styles.card} aria-labelledby="workspaces-title">
            <div>
              <h2 id="workspaces-title" className={styles.cardHeading}>
                Workspaces &amp; Activity
              </h2>
              <p className={styles.helperText}>
                {profile?.isSuperAdmin
                  ? 'Manage your organizations, notifications, or open the Super Admin console.'
                  : 'Manage your organizations, browse events, or check your notifications.'}
              </p>
            </div>
            <div className={styles.workspaceLinks}>
              <Link to="/organizations" className={styles.workspaceLink}>
                <span className={styles.linkIcon} aria-hidden="true">
                  ◎
                </span>
                <span>
                  My Organizations
                  <span className={styles.linkHelp}>
                    Open your event workspaces
                  </span>
                </span>
                <span className={styles.linkArrow} aria-hidden="true">
                  ↗
                </span>
              </Link>
              <Link
                to="/organizations/new"
                className={`${styles.workspaceLink} ${styles.workspacePrimary}`}
              >
                <span className={styles.linkIcon} aria-hidden="true">
                  ＋
                </span>
                <span>
                  Create Organization
                  <span className={styles.linkHelp}>Start a new workspace</span>
                </span>
                <span className={styles.linkArrow} aria-hidden="true">
                  ↗
                </span>
              </Link>
              <Link to="/notifications" className={styles.workspaceLink}>
                <span className={styles.linkIcon} aria-hidden="true">
                  ✳
                </span>
                <span>
                  Notifications
                  <span className={styles.linkHelp}>
                    View your latest updates
                  </span>
                </span>
                <span className={styles.linkArrow} aria-hidden="true">
                  ↗
                </span>
              </Link>
              {profile?.isSuperAdmin ? (
                <Link
                  to="/admin/organizations"
                  className={styles.workspaceLink}
                >
                  <span className={styles.linkIcon} aria-hidden="true">
                    ◇
                  </span>
                  <span>
                    Super Admin Console
                    <span className={styles.linkHelp}>
                      Manage platform organizations
                    </span>
                  </span>
                  <span className={styles.linkArrow} aria-hidden="true">
                    ↗
                  </span>
                </Link>
              ) : null}
            </div>
          </article>

          <article
            className={`${styles.card} ${styles.accessCard}`}
            aria-labelledby="account-access-title"
          >
            <div>
              <h2 id="account-access-title" className={styles.cardHeading}>
                Account access
              </h2>
              <p className={styles.helperText}>
                Finished for now? Sign out of this session.
              </p>
            </div>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => void handleSignOut()}
              disabled={isLoggingOut}
              aria-busy={isLoggingOut}
            >
              {isLoggingOut ? 'Signing out…' : 'Sign out'}
            </button>
          </article>
        </div>
      </div>
    </section>
  );
}
