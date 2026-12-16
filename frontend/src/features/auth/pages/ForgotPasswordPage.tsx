import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { requestPasswordReset } from '../auth.api';
import { parseApiError } from '../auth-errors';
import {
  type ForgotPasswordFormValues,
  forgotPasswordSchema,
} from '../auth.schemas';
import { AuthBanner } from '../components/AuthBanner';
import { AuthShell } from '../components/AuthShell';
import styles from '../components/Auth.module.css';

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });

  async function onSubmit(values: ForgotPasswordFormValues) {
    setErrorMessage(null);
    const normalizedEmail = values.email.trim().toLowerCase();

    try {
      const res = await requestPasswordReset({ email: normalizedEmail });
      navigate(`/reset-password?email=${encodeURIComponent(normalizedEmail)}`, {
        state: {
          email: normalizedEmail,
          requested: true,
          infoMessage: res.message,
        },
      });
    } catch (error) {
      const parsed = parseApiError(error);
      if (parsed.fieldErrors.email?.[0]) {
        setError('email', {
          type: 'server',
          message: parsed.fieldErrors.email[0],
        });
      }
      setErrorMessage(parsed.message);
    }
  }

  return (
    <AuthShell footerLabel="Password Recovery">
      <main className={styles.card}>
        <div className={styles.cardHeader}>
          <span className={styles.kicker}>PASSWORD RECOVERY · STEP 1 OF 2</span>
          <h1 id="forgot-title" className={styles.cardTitle}>
            Reset your password
          </h1>
          <p id="forgot-instructions" className={styles.cardSubtitle}>
            Enter your registered email address and we will send a 6-digit
            recovery code.
          </p>
        </div>

        {errorMessage ? (
          <div id="forgot-form-error">
            <AuthBanner tone="error" message={errorMessage} />
          </div>
        ) : null}

        <form
          onSubmit={handleSubmit(onSubmit)}
          className={styles.form}
          aria-busy={isSubmitting}
          aria-labelledby="forgot-title"
          aria-describedby={
            errorMessage
              ? 'forgot-instructions forgot-form-error'
              : 'forgot-instructions'
          }
          noValidate
        >
          <div className={styles.field}>
            <label htmlFor="forgot-email" className={styles.labelText}>
              Email address
            </label>
            <input
              id="forgot-email"
              type="email"
              autoComplete="email"
              disabled={isSubmitting}
              aria-invalid={errors.email ? 'true' : undefined}
              aria-describedby={errors.email ? 'forgot-email-error' : undefined}
              className={`${styles.input} ${errors.email ? styles.inputInvalid : ''}`}
              {...register('email')}
            />
            {errors.email ? (
              <span id="forgot-email-error" className={styles.fieldError}>
                {errors.email.message}
              </span>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className={styles.primaryButton}
          >
            {isSubmitting ? 'Sending code…' : 'Send Recovery Code'}
          </button>
        </form>

        <div className={styles.cardFooter}>
          <Link to="/login" className={styles.inlineLink}>
            Back to Sign in
          </Link>
        </div>
      </main>
    </AuthShell>
  );
}
