import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { registerUser } from '../auth.api';
import { parseApiError } from '../auth-errors';
import { type RegisterFormValues, registerSchema } from '../auth.schemas';
import { AuthBanner } from '../components/AuthBanner';
import { AuthShell } from '../components/AuthShell';
import styles from '../components/Auth.module.css';
import { PasswordInput } from '../components/PasswordInput';

export function RegisterPage() {
  const navigate = useNavigate();
  const [formError, setFormError] = useState<{
    message: string;
    isEmailTaken?: boolean;
    attemptedEmail?: string;
  } | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      name: '',
      email: '',
      rollNumber: '',
      password: '',
      confirmPassword: '',
    },
  });

  async function onSubmit(values: RegisterFormValues) {
    setFormError(null);
    const normalizedEmail = values.email.trim().toLowerCase();
    const trimmedRoll = values.rollNumber?.trim();

    try {
      const result = await registerUser({
        name: values.name.trim(),
        email: normalizedEmail,
        password: values.password,
        rollNumber: trimmedRoll && trimmedRoll.length > 0 ? trimmedRoll : null,
      });

      navigate(`/verify-email?email=${encodeURIComponent(result.email)}`, {
        replace: true,
        state: { email: result.email, justRegistered: true },
      });
    } catch (error) {
      const parsed = parseApiError(error);
      for (const [field, messages] of Object.entries(parsed.fieldErrors)) {
        if (
          field === 'name' ||
          field === 'email' ||
          field === 'rollNumber' ||
          field === 'password'
        ) {
          setError(field, { type: 'server', message: messages[0] });
        }
      }
      setFormError({
        message: parsed.message,
        isEmailTaken: parsed.code === 'EMAIL_TAKEN',
        attemptedEmail: normalizedEmail,
      });
    }
  }

  return (
    <AuthShell
      tagline="Create your account to buy tickets or launch an organization."
      footerLabel="Email Verification Required"
    >
      <main className={styles.card}>
        <div className={styles.cardHeader}>
          <h1 id="register-title" className={styles.cardTitle}>
            Create your account
          </h1>
          <p id="register-instructions" className={styles.cardSubtitle}>
            We will send a 6-digit verification code to your email.
          </p>
        </div>

        {formError ? (
          <div id="register-form-error">
            <AuthBanner
              tone="error"
              message={formError.message}
              action={
                formError.isEmailTaken && formError.attemptedEmail ? (
                  <div
                    style={{
                      display: 'flex',
                      gap: '0.75rem',
                      flexWrap: 'wrap',
                    }}
                  >
                    <Link to="/login" className={styles.inlineLink}>
                      Sign in instead →
                    </Link>
                    <Link
                      to={`/verify-email?email=${encodeURIComponent(formError.attemptedEmail)}`}
                      className={styles.inlineLink}
                    >
                      Resend verification OTP →
                    </Link>
                  </div>
                ) : undefined
              }
            />
          </div>
        ) : null}

        <form
          onSubmit={handleSubmit(onSubmit)}
          className={styles.form}
          aria-busy={isSubmitting}
          aria-labelledby="register-title"
          aria-describedby={
            formError
              ? 'register-instructions register-form-error'
              : 'register-instructions'
          }
          noValidate
        >
          <div className={styles.field}>
            <label htmlFor="register-name" className={styles.labelText}>
              Full name
            </label>
            <input
              id="register-name"
              type="text"
              autoComplete="name"
              disabled={isSubmitting}
              aria-invalid={errors.name ? 'true' : undefined}
              aria-describedby={errors.name ? 'register-name-error' : undefined}
              className={`${styles.input} ${errors.name ? styles.inputInvalid : ''}`}
              {...register('name')}
            />
            {errors.name ? (
              <span id="register-name-error" className={styles.fieldError}>
                {errors.name.message}
              </span>
            ) : null}
          </div>

          <div className={styles.field}>
            <label htmlFor="register-email" className={styles.labelText}>
              Email address
            </label>
            <input
              id="register-email"
              type="email"
              autoComplete="email"
              disabled={isSubmitting}
              aria-invalid={errors.email ? 'true' : undefined}
              aria-describedby={
                errors.email ? 'register-email-error' : undefined
              }
              className={`${styles.input} ${errors.email ? styles.inputInvalid : ''}`}
              {...register('email')}
            />
            {errors.email ? (
              <span id="register-email-error" className={styles.fieldError}>
                {errors.email.message}
              </span>
            ) : null}
          </div>

          <div className={styles.field}>
            <div className={styles.labelRow}>
              <label htmlFor="register-roll" className={styles.labelText}>
                Roll number
              </label>
              <span id="register-roll-help" className={styles.optionalHint}>
                Optional
              </span>
            </div>
            <input
              id="register-roll"
              type="text"
              placeholder="e.g. BCS-123"
              disabled={isSubmitting}
              aria-invalid={errors.rollNumber ? 'true' : undefined}
              aria-describedby={
                errors.rollNumber
                  ? 'register-roll-help register-roll-error'
                  : 'register-roll-help'
              }
              className={`${styles.input} ${errors.rollNumber ? styles.inputInvalid : ''}`}
              {...register('rollNumber')}
            />
            {errors.rollNumber ? (
              <span id="register-roll-error" className={styles.fieldError}>
                {errors.rollNumber.message}
              </span>
            ) : null}
          </div>

          <div className={styles.field}>
            <label htmlFor="register-password" className={styles.labelText}>
              Password
            </label>
            <PasswordInput
              id="register-password"
              autoComplete="new-password"
              disabled={isSubmitting}
              hasError={Boolean(errors.password)}
              aria-describedby={
                errors.password
                  ? 'register-password-help register-password-error'
                  : 'register-password-help'
              }
              {...register('password')}
            />
            <span id="register-password-help" className={styles.helperText}>
              8 to 72 UTF-8 bytes. Passphrases welcome.
            </span>
            {errors.password ? (
              <span id="register-password-error" className={styles.fieldError}>
                {errors.password.message}
              </span>
            ) : null}
          </div>

          <div className={styles.field}>
            <label htmlFor="register-confirm" className={styles.labelText}>
              Confirm password
            </label>
            <PasswordInput
              id="register-confirm"
              autoComplete="new-password"
              disabled={isSubmitting}
              hasError={Boolean(errors.confirmPassword)}
              visibilityLabel="password confirmation"
              aria-describedby={
                errors.confirmPassword ? 'register-confirm-error' : undefined
              }
              {...register('confirmPassword')}
            />
            {errors.confirmPassword ? (
              <span id="register-confirm-error" className={styles.fieldError}>
                {errors.confirmPassword.message}
              </span>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className={styles.primaryButton}
          >
            {isSubmitting ? 'Creating account…' : 'Create account'}
          </button>
        </form>

        <p className={styles.cardFooter}>
          Already have an account?{' '}
          <Link to="/login" className={styles.inlineLink}>
            Sign in
          </Link>
        </p>
      </main>
    </AuthShell>
  );
}
