import { forwardRef, useState, type InputHTMLAttributes } from 'react';
import styles from './Auth.module.css';

interface PasswordInputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type'
> {
  hasError?: boolean;
  visibilityLabel?: string;
}

export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(
  function PasswordInput(
    { hasError, className, visibilityLabel = 'password', ...props },
    ref,
  ) {
    const [visible, setVisible] = useState(false);

    const inputClasses = [
      styles.input,
      styles.inputWithAction,
      hasError ? styles.inputInvalid : '',
      className ?? '',
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <div className={styles.inputWrapper}>
        <input
          ref={ref}
          type={visible ? 'text' : 'password'}
          aria-invalid={hasError ? 'true' : undefined}
          className={inputClasses}
          {...props}
        />
        <button
          type="button"
          className={styles.eyeButton}
          disabled={props.disabled}
          onClick={() => setVisible((prev) => !prev)}
          aria-label={`${visible ? 'Hide' : 'Show'} ${visibilityLabel}`}
          aria-controls={props.id}
          aria-pressed={visible}
        >
          {visible ? (
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
              <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
              <path d="m1 1 22 22" />
            </svg>
          ) : (
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          )}
        </button>
      </div>
    );
  },
);
