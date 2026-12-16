import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import { resendVerificationOtp, verifyEmailOtp } from '../auth.api';
import { useAuth } from '../auth-context';
import { parseApiError } from '../auth-errors';
import { type VerifyEmailFormValues, verifyEmailSchema } from '../auth.schemas';
import { AuthBanner } from '../components/AuthBanner';
import { AuthShell } from '../components/AuthShell';
import styles from '../components/Auth.module.css';
import { OtpInput } from '../components/OtpInput';
import { useCountdown } from '../useCountdown';

interface VerifyLocationState {
  email?: string;
  justRegistered?: boolean;
}

export function VerifyEmailPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { setAuthNotice } = useAuth();

  const routeState = (location.state as VerifyLocationState | null) ?? null;
  const initialEmail = routeState?.email ?? searchParams.get('email') ?? '';

  const { secondsLeft, formatted, start } = useCountdown(
    routeState?.justRegistered ? 60 : 0,
  );
  const [isResending, setIsResending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resendMessage, setResendMessage] = useState<string | null>(
    routeState?.justRegistered
      ? 'Account created. Check your email for the 6-digit verification code, or use Resend once the timer finishes if it did not arrive.'
      : null,
  );

  const {
    register,
    control,
    handleSubmit,
    getValues,
    trigger,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<VerifyEmailFormValues>({
    resolver: zodResolver(verifyEmailSchema),
    defaultValues: {
      email: initialEmail,
      otp: '',
    },
  });

  async function onSubmit(values: VerifyEmailFormValues) {
    setErrorMessage(null);
    setResendMessage(null);
    const normalizedEmail = values.email.trim().toLowerCase();

    try {
      await verifyEmailOtp({
        email: normalizedEmail,
        otp: values.otp.trim(),
      });

      setAuthNotice({
        kind: 'verified',
        title: 'Email Verified',
        message: 'Your email has been verified. Sign in with your credentials.',
        email: normalizedEmail,
      });
      navigate('/login', {
        replace: true,
        state: { email: normalizedEmail },
      });
    } catch (error) {
      const parsed = parseApiError(error);
      for (const [field, messages] of Object.entries(parsed.fieldErrors)) {
        if (field === 'email' || field === 'otp') {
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
    setResendMessage(null);
    setIsResending(true);

    try {
      const email = getValues('email').trim().toLowerCase();
      const response = await resendVerificationOtp({ email });
      setResendMessage(response.message);
      start(60);
    } catch (error) {
      const parsed = parseApiError(error);
      setErrorMessage(parsed.message);
    } finally {
      setIsResending(false);
    }
  }

  return (
    <AuthShell footerLabel="Secure Account Verification">
      <main className={styles.card}>
        <div className={styles.cardHeader}>
          <span className={styles.kicker}>EMAIL VERIFICATION</span>
          <h1 id="verify-title" className={styles.cardTitle}>
            Enter 6-digit verification code
          </h1>
          <p id="verify-instructions" className={styles.cardSubtitle}>
            {initialEmail ? (
              <>
                Verification code for{' '}
                <span className={styles.monoHighlight}>{initialEmail}</span>.
                Codes expire in 10 minutes.
              </>
            ) : (
              'Enter your registered email and the 6-digit code sent to your inbox.'
            )}
          </p>
        </div>

        {resendMessage ? (
          <AuthBanner tone="info" message={resendMessage} />
        ) : null}

        {errorMessage ? (
          <div id="verify-form-error">
            <AuthBanner
              tone="error"
              title="Verification Failed"
              message={errorMessage}
            />
          </div>
        ) : null}

        <form
          onSubmit={handleSubmit(onSubmit)}
          className={styles.form}
          aria-busy={isSubmitting}
          aria-labelledby="verify-title"
          aria-describedby={
            errorMessage
              ? 'verify-instructions verify-form-error'
              : 'verify-instructions'
          }
          noValidate
        >
          <div className={styles.field}>
            <label htmlFor="verify-email" className={styles.labelText}>
              Email address
            </label>
            <input
              id="verify-email"
              type="email"
              autoComplete="email"
              disabled={isSubmitting || isResending}
              aria-invalid={errors.email ? 'true' : undefined}
              aria-describedby={errors.email ? 'verify-email-error' : undefined}
              className={`${styles.input} ${errors.email ? styles.inputInvalid : ''}`}
              {...register('email')}
            />
            {errors.email ? (
              <span id="verify-email-error" className={styles.fieldError}>
                {errors.email.message}
              </span>
            ) : null}
          </div>

          <div className={styles.field}>
            <span id="verify-otp-label" className={styles.labelText}>
              6-digit verification code
            </span>
            <Controller
              name="otp"
              control={control}
              render={({ field }) => (
                <OtpInput
                  id="verify-otp"
                  labelledBy="verify-otp-label"
                  describedBy={
                    errors.otp
                      ? 'verify-otp-help verify-otp-error'
                      : 'verify-otp-help'
                  }
                  value={field.value}
                  onChange={field.onChange}
                  disabled={isSubmitting}
                  hasError={Boolean(errors.otp)}
                  label="6-digit email verification code"
                />
              )}
            />
            <span id="verify-otp-help" className={styles.helperText}>
              Enter all six digits. You can paste a code or use Left and Right
              arrow keys.
            </span>
            {errors.otp ? (
              <span id="verify-otp-error" className={styles.fieldError}>
                {errors.otp.message}
              </span>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className={styles.primaryButton}
          >
            {isSubmitting ? 'Verifying…' : 'Verify Email'}
          </button>
        </form>

        <div className={styles.resendRow}>
          <span className={styles.countdown} aria-live="polite">
            {secondsLeft > 0
              ? `Resend in ${formatted}`
              : 'Ready to resend code'}
          </span>
          <button
            type="button"
            onClick={() => void handleResend()}
            disabled={secondsLeft > 0 || isResending || isSubmitting}
            className={styles.inlineLink}
          >
            {isResending ? 'Sending…' : 'Resend Verification Code'}
          </button>
        </div>

        <p className={styles.cardFooter}>
          Already verified?{' '}
          <Link to="/login" className={styles.inlineLink}>
            Back to Sign in
          </Link>
        </p>
      </main>
    </AuthShell>
  );
}
