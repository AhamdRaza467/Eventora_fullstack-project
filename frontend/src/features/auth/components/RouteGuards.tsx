import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth-context';
import { resolvePostLoginPath } from '../auth-redirect.utils';
import styles from './Auth.module.css';

function SessionLoadingState() {
  return (
    <div className={styles.authViewport}>
      <div className={styles.authContainer}>
        <div className={styles.card} role="status" aria-live="polite">
          <span className={styles.kicker}>EVENTORA ACCOUNT</span>
          <h1 className={styles.cardTitle}>Loading your account…</h1>
          <p className={styles.cardSubtitle}>
            Please wait while we verify your sign-in status.
          </p>
        </div>
      </div>
    </div>
  );
}

export function ProtectedRoute() {
  const { status, authNotice, isLoggingOut, suppressNextFromCapture } =
    useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return <SessionLoadingState />;
  }

  if (status !== 'authenticated') {
    const skipFrom =
      suppressNextFromCapture ||
      isLoggingOut ||
      authNotice?.kind === 'logged_out' ||
      authNotice?.kind === 'account_restricted';
    return (
      <Navigate
        to="/login"
        replace
        state={skipFrom ? null : { from: location }}
      />
    );
  }

  return <Outlet />;
}

export function GuestOnlyRoute() {
  const {
    status,
    user,
    previousUserEmail,
    authNotice,
    suppressNextFromCapture,
  } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return <SessionLoadingState />;
  }

  if (status === 'authenticated') {
    const nextPath = resolvePostLoginPath({
      state: location.state,
      nextUserEmail: user?.email,
      previousUserEmail,
      authNotice,
      skipProtectedFrom: suppressNextFromCapture,
    });
    return <Navigate to={nextPath} replace state={null} />;
  }

  return <Outlet />;
}

export function SuperAdminRoute() {
  const { status, user } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return <SessionLoadingState />;
  }

  if (status !== 'authenticated') {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (!user?.isSuperAdmin) {
    return <Navigate to="/account" replace />;
  }

  return <Outlet />;
}
