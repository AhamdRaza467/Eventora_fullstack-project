import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth-context';
import styles from './Auth.module.css';

function SessionLoadingState() {
  return (
    <div className={styles.authViewport}>
      <div className={styles.authContainer}>
        <div className={styles.card} role="status" aria-live="polite">
          <span className={styles.kicker}>SESSION CHECK</span>
          <h1 className={styles.cardTitle}>Restoring your session…</h1>
          <p className={styles.cardSubtitle}>
            Verifying your Eventora credentials securely.
          </p>
        </div>
      </div>
    </div>
  );
}

export function ProtectedRoute() {
  const { status } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return <SessionLoadingState />;
  }

  if (status !== 'authenticated') {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <Outlet />;
}

export function GuestOnlyRoute() {
  const { status } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return <SessionLoadingState />;
  }

  if (status === 'authenticated') {
    const state = location.state as { from?: { pathname?: string } } | null;
    const nextPath =
      state?.from?.pathname && state.from.pathname.startsWith('/')
        ? state.from.pathname
        : '/account';
    return <Navigate to={nextPath} replace />;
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
