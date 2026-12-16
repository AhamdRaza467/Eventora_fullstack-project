import { useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import styles from './Auth.module.css';

interface OtpInputProps {
  id?: string;
  labelledBy?: string;
  describedBy?: string;
  value: string;
  onChange: (nextValue: string) => void;
  disabled?: boolean;
  hasError?: boolean;
  label?: string;
}

const OTP_LENGTH = 6;

export function OtpInput({
  id,
  labelledBy,
  describedBy,
  value,
  onChange,
  disabled = false,
  hasError = false,
  label = '6-digit verification code',
}: OtpInputProps) {
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from(
    { length: OTP_LENGTH },
    (_, idx) => value[idx] ?? '',
  );

  function updateAt(index: number, nextChar: string) {
    const nextDigits = [...digits];
    nextDigits[index] = nextChar;
    onChange(nextDigits.join(''));
  }

  function focusIndex(index: number) {
    const clamped = Math.max(0, Math.min(OTP_LENGTH - 1, index));
    inputsRef.current[clamped]?.focus();
    inputsRef.current[clamped]?.select();
  }

  function handleChange(index: number, raw: string) {
    const numeric = raw.replace(/\D/g, '');
    if (!numeric) {
      updateAt(index, '');
      return;
    }

    if (numeric.length > 1) {
      const merged = [...digits];
      for (
        let offset = 0;
        offset < numeric.length && index + offset < OTP_LENGTH;
        offset++
      ) {
        merged[index + offset] = numeric[offset] ?? '';
      }
      onChange(merged.join(''));
      focusIndex(Math.min(OTP_LENGTH - 1, index + numeric.length));
      return;
    }

    updateAt(index, numeric);
    if (index < OTP_LENGTH - 1) {
      focusIndex(index + 1);
    }
  }

  function handleKeyDown(
    index: number,
    event: KeyboardEvent<HTMLInputElement>,
  ) {
    if (event.key === 'Backspace') {
      if (digits[index]) {
        event.preventDefault();
        updateAt(index, '');
      } else if (index > 0) {
        event.preventDefault();
        updateAt(index - 1, '');
        focusIndex(index - 1);
      }
      return;
    }

    if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault();
      focusIndex(index - 1);
    } else if (event.key === 'ArrowRight' && index < OTP_LENGTH - 1) {
      event.preventDefault();
      focusIndex(index + 1);
    }
  }

  function handlePaste(event: ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '');
    if (!pasted) {
      return;
    }
    event.preventDefault();
    const next = pasted.slice(0, OTP_LENGTH);
    onChange(next);
    focusIndex(Math.min(OTP_LENGTH - 1, next.length));
  }

  return (
    <div
      id={id}
      className={styles.otpGrid}
      role="group"
      aria-label={label}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-invalid={hasError ? 'true' : undefined}
    >
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(el) => {
            inputsRef.current[index] = el;
          }}
          type="text"
          id={id ? `${id}-${index + 1}` : undefined}
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={1}
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          aria-label={`Digit ${index + 1} of ${OTP_LENGTH}`}
          aria-describedby={describedBy}
          aria-invalid={hasError ? 'true' : undefined}
          disabled={disabled}
          value={digit}
          onChange={(e) => handleChange(index, e.target.value)}
          onKeyDown={(e) => handleKeyDown(index, e)}
          onPaste={handlePaste}
          className={`${styles.otpCell} ${hasError ? styles.otpCellInvalid : ''}`}
        />
      ))}
    </div>
  );
}
