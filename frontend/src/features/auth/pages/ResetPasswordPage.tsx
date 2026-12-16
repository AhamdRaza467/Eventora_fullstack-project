import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { requestPasswordReset, resetPassword } from '../auth.api';
import { parseApiError } from '../auth-errors';
import {
  type ResetPasswordFormValues,
  resetPasswordSchema,
} from '../auth.schemas';
import { AuthBanner } from '../components/AuthBanner';
import { AuthShell } from '../components/AuthShell';
import styles from '../components/Auth.module.css';
import { OtpInput } from '../components/OtpInput';
import { PasswordInput } from '../components/PasswordInput';
import { useCountdown } from '../useCountdown';

interface ResetLocationState {
  email?: string;
  requested?: boolean;
  infoMessage?: string;
}

export function ResetPasswordPage() {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const routeState = (location.state as ResetLocationState | null) ?? null;
  const initialEmail = routeState?.email ?? searchParams.get('email') ?? '';

  const { secondsLeft, formatted, start } = useCountdown(
    routeState?.requested ? 60 : 0,
  );
  const [isResending, setIsResending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(
    routeState?.infoMessage ?? null,
  );
  const [resetDone, setResetDone] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    getValues,
    trigger,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: {
      email: initialEmail,
      otp: '',
      newPassword: '',
      confirmPassword: '',
    },
  });

  async function onSubmit(values: ResetPasswordFormValues) {
    setErrorMessage(null);
    setInfoMessage(null);
    const normalizedEmail = values.email.trim().toLowerCase();

    try {
      await resetPassword({
        email: normalizedEmail,
        otp: values.otp.trim(),
        newPassword: values.newPassword,
      });
      setResetDone(true);
    } catch (error) {
      const parsed = parseApiError(error);
      for (const [field, messages] of Object.entries(parsed.fieldErrors)) {
        if (field === 'email' || field === 'otp' || field === 'newPassword') {
          setError(field, { type: 'server', message: messages[0] });
        }
      }
      setErrorMessage(parsed.message);
    }
  }

  async function handleResend() {
    if (secondsLeft > 0 || isResending) {
      return;
    }

    const emailValid = await trigger('email');
    if (!emailValid) {
      return;
    }

    setErrorMessage(null);
    setInfoMessage(null);
    setIsResending(true);

    try {
      const email = getValues('email').trim().toLowerCase();
      const res = await requestPasswordReset({ email });
      setInfoMessage(res.message);
      start(60);
    } catch (error) {
      const parsed = parseApiError(error);
      setErrorMessage(parsed.message);
    } finally {
      setIsResending(false);
    }
  }

  return (
    <AuthShell footerLabel="Password Recovery">
      <main className={styles.card}>
        <div className={styles.cardHeader}>
          <span className={styles.kicker}>STEP 2 OF 2</span>
          <h1 id="reset-title" className={styles.cardTitle}>
            Choose a new password
          </h1>
          <p id="reset-instructions" className={styles.cardSubtitle}>
            {initialEmail ? (
              <>
                Enter the 6-digit recovery code sent to{' '}
                <span className={styles.monoHighlight}>{initialEmail}</span>.
              </>
            ) : (
              'Enter your email, 6-digit recovery OTP, and your new password.'
            )}
          </p>
        </div>

        {resetDone ? (
          <>
            <AuthBanner
              tone="success"
              title="Password Updated"
              message="Your password has been updated and active sessions have been signed out. You can now sign in with your new credentials."
            />
            <Link
              to="/login"
              state={{ email: getValues('email').trim().toLowerCase() }}
              className={styles.secondaryButton}
            >
              Sign in with new password →
            </Link>
          </>
        ) : (
          <>
            {infoMessage ? (
              <AuthBanner tone="info" message={infoMessage} />
            ) : null}

            {errorMessage ? (
              <div id="reset-form-error">
                <AuthBanner tone="error" message={errorMessage} />
              </div>
            ) : null}

            <form
              onSubmit={handleSubmit(onSubmit)}
              className={styles.form}
              aria-busy={isSubmitting}
              aria-labelledby="reset-title"
              aria-describedby={
                errorMessage
                  ? 'reset-instructions reset-form-error'
                  : 'reset-instructions'
              }
              noValidate
            >
              <div className={styles.field}>
                <label htmlFor="reset-email" className={styles.labelText}>
                  Email address
                </label>
                <input
                  id="reset-email"
                  type="email"
                  autoComplete="email"
                  disabled={isSubmitting || isResending}
                  aria-invalid={errors.email ? 'true' : undefined}
                  aria-describedby={
                    errors.email ? 'reset-email-error' : undefined
                  }
                  className={`${styles.input} ${errors.email ? styles.inputInvalid : ''}`}
                  {...register('email')}
                />
                {errors.email ? (
                  <span id="reset-email-error" className={styles.fieldError}>
                    {errors.email.message}
                  </span>
                ) : null}
              </div>

              <div className={styles.field}>
                <span id="reset-otp-label" className={styles.labelText}>
                  6-digit recovery OTP
                </span>
                <Controller
                  name="otp"
                  control={control}
                  render={({ field }) => (
                    <OtpInput
                      id="reset-otp"
                      labelledBy="reset-otp-label"
                      describedBy={
                        errors.otp
                          ? 'reset-otp-help reset-otp-error'
                          : 'reset-otp-help'
                      }
                      value={field.value}
                      onChange={field.onChange}
                      disabled={isSubmitting}
                      hasError={Boolean(errors.otp)}
                      label="6-digit password recovery OTP"
                    />
                  )}
                />
                <span id="reset-otp-help" className={styles.helperText}>
                  Enter all six digits. You can paste a code or use Left and
                  Right arrow keys.
                </span>
                {errors.otp ? (
                  <span id="reset-otp-error" className={styles.fieldError}>
                    {errors.otp.message}
                  </span>
                ) : null}
              </div>

              <div className={styles.field}>
                <label htmlFor="reset-password" className={styles.labelText}>
                  New password
                </label>
                <PasswordInput
                  id="reset-password"
                  autoComplete="new-password"
                  disabled={isSubmitting}
                  hasError={Boolean(errors.newPassword)}
                  visibilityLabel="new password"
                  aria-describedby={
                    errors.newPassword
                      ? 'reset-password-help reset-password-error'
                      : 'reset-password-help'
                  }
                  {...register('newPassword')}
                />
                <span id="reset-password-help" className={styles.helperText}>
                  8 to 72 UTF-8 bytes. Existing sessions will be revoked.
                </span>
                {errors.newPassword ? (
                  <span id="reset-password-error" className={styles.fieldError}>
                    {errors.newPassword.message}
                  </span>
                ) : null}
              </div>

              <div className={styles.field}>
                <label htmlFor="reset-confirm" className={styles.labelText}>
                  Confirm new password
                </label>
                <PasswordInput
                  id="reset-confirm"
                  autoComplete="new-password"
                  disabled={isSubmitting}
                  hasError={Boolean(errors.confirmPassword)}
                  visibilityLabel="new password confirmation"
                  aria-describedby={
                    errors.confirmPassword ? 'reset-confirm-error' : undefined
                  }
                  {...register('confirmPassword')}
                />
                {errors.confirmPassword ? (
                  <span id="reset-confirm-error" className={styles.fieldError}>
                    {errors.confirmPassword.message}
                  </span>
                ) : null}
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className={styles.primaryButton}
              >
                {isSubmitting ? 'Updating password…' : 'Update Password'}
              </button>
            </form>

            <div className={styles.resendRow}>
              <span className={styles.countdown} aria-live="polite">
                {secondsLeft > 0
                  ? `Resend in ${formatted}`
                  : 'Need another code?'}
              </span>
              <button
                type="button"
                onClick={() => void handleResend()}
                disabled={secondsLeft > 0 || isResending || isSubmitting}
                className={styles.inlineLink}
              >
                {isResending ? 'Sending…' : 'Resend Recovery Code'}
              </button>
            </div>

            <div className={styles.cardFooter}>
              <Link to="/login" className={styles.inlineLink}>
                Back to Sign in
              </Link>
            </div>
          </>
        )}
      </main>
    </AuthShell>
  );
}
