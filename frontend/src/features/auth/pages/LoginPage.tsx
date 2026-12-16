import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth-context';
import { parseApiError } from '../auth-errors';
import {
  type RedirectLocationState,
  resolvePostLoginPath,
} from '../auth-redirect.utils';
import { type LoginFormValues, loginSchema } from '../auth.schemas';
import { AuthBanner, type BannerTone } from '../components/AuthBanner';
import { AuthShell } from '../components/AuthShell';
import styles from '../components/Auth.module.css';
import { PasswordInput } from '../components/PasswordInput';
import type { AuthNoticeKind } from '../auth.types';

const NOTICE_TONE: Record<AuthNoticeKind, BannerTone> = {
  session_expired: 'warning',
  account_restricted: 'error',
  logged_out: 'info',
  verified: 'success',
  password_reset: 'success',
};

interface LoginLocationState extends RedirectLocationState {
  email?: string;
}

export function LoginPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    login,
    authNotice,
    previousUserEmail,
    suppressNextFromCapture,
    clearAuthNotice,
    consumeSuppressNextFromCapture,
  } = useAuth();

  useEffect(() => {
    if (suppressNextFromCapture) {
      consumeSuppressNextFromCapture();
    }
  }, [suppressNextFromCapture, consumeSuppressNextFromCapture]);

  const routeState = (location.state as LoginLocationState | null) ?? null;
  const initialEmail = routeState?.email ?? authNotice?.email ?? '';

  const [loginError, setLoginError] = useState<{
    code?: string;
    message: string;
    emailAttempt?: string;
  } | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: initialEmail,
      password: '',
    },
  });

  async function onSubmit(values: LoginFormValues) {
    setLoginError(null);
    const normalizedEmail = values.email.trim().toLowerCase();
    const target = resolvePostLoginPath({
      state: routeState,
      nextUserEmail: normalizedEmail,
      previousUserEmail,
      authNotice,
      skipProtectedFrom: suppressNextFromCapture,
    });
    clearAuthNotice();

    try {
      await login({
        email: normalizedEmail,
        password: values.password,
      });

      navigate(target, { replace: true, state: null });
    } catch (error) {
      const parsed = parseApiError(error);
      for (const [field, messages] of Object.entries(parsed.fieldErrors)) {
        if (field === 'email' || field === 'password') {
          setError(field, { type: 'server', message: messages[0] });
        }
      }
      setLoginError({
        code: parsed.code,
        message: parsed.message,
        emailAttempt: normalizedEmail,
      });
    }
  }

  return (
    <AuthShell
      tagline="One account for buying tickets, managing organizations, and gate scanning."
      footerLabel="Single Account Sign-In"
    >
      <main className={styles.card}>
        <div className={styles.cardHeader}>
          <h1 id="login-title" className={styles.cardTitle}>
            Sign in to your account
          </h1>
          <p id="login-instructions" className={styles.cardSubtitle}>
            Your permissions are loaded automatically after sign-in.
          </p>
        </div>

        {authNotice && !loginError ? (
          <AuthBanner
            tone={NOTICE_TONE[authNotice.kind]}
            title={authNotice.title}
            message={authNotice.message}
          />
        ) : null}

        {loginError ? (
          <div id="login-form-error">
            <AuthBanner
              tone={
                loginError.code === 'EMAIL_NOT_VERIFIED' ? 'warning' : 'error'
              }
              title={
                loginError.code === 'ACCOUNT_NOT_ACTIVE'
                  ? 'Account Suspended / Access Restricted'
                  : loginError.code === 'EMAIL_NOT_VERIFIED'
                    ? 'Email Verification Required'
                    : undefined
              }
              message={loginError.message}
              action={
                loginError.code === 'EMAIL_NOT_VERIFIED' &&
                loginError.emailAttempt ? (
                  <Link
                    to={`/verify-email?email=${encodeURIComponent(loginError.emailAttempt)}`}
                    className={styles.inlineLink}
                  >
                    Verify your email now →
                  </Link>
                ) : undefined
              }
            />
          </div>
        ) : null}

        <form
          onSubmit={handleSubmit(onSubmit)}
          className={styles.form}
          aria-busy={isSubmitting}
          aria-labelledby="login-title"
          aria-describedby={
            loginError
              ? 'login-instructions login-form-error'
              : 'login-instructions'
          }
          noValidate
        >
          <div className={styles.field}>
            <label htmlFor="login-email" className={styles.labelText}>
              Email address
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              disabled={isSubmitting}
              aria-invalid={errors.email ? 'true' : undefined}
              aria-describedby={errors.email ? 'login-email-error' : undefined}
              className={`${styles.input} ${errors.email ? styles.inputInvalid : ''}`}
              {...register('email')}
            />
            {errors.email ? (
              <span id="login-email-error" className={styles.fieldError}>
                {errors.email.message}
              </span>
            ) : null}
          </div>

          <div className={styles.field}>
            <div className={styles.labelRow}>
              <label htmlFor="login-password" className={styles.labelText}>
                Password
              </label>
              <Link to="/forgot-password" className={styles.inlineLink}>
                Forgot password?
              </Link>
            </div>
            <PasswordInput
              id="login-password"
              autoComplete="current-password"
              disabled={isSubmitting}
              hasError={Boolean(errors.password)}
              aria-describedby={
                errors.password ? 'login-password-error' : undefined
              }
              {...register('password')}
            />
            {errors.password ? (
              <span id="login-password-error" className={styles.fieldError}>
                {errors.password.message}
              </span>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className={styles.primaryButton}
          >
            {isSubmitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <p className={styles.cardFooter}>
          New to Eventora?{' '}
          <Link to="/register" className={styles.inlineLink}>
            Create an account
          </Link>
        </p>
      </main>
    </AuthShell>
  );
}
