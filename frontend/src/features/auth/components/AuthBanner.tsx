import type { ReactNode } from 'react';
import styles from './Auth.module.css';

export type BannerTone = 'error' | 'warning' | 'success' | 'info';

interface AuthBannerProps {
  tone: BannerTone;
  title?: string;
  message: string;
  action?: ReactNode;
}

function BannerIcon({ tone }: { tone: BannerTone }) {
  if (tone === 'success') {
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden="true"
        className={styles.bannerIcon}
      >
        <circle cx="12" cy="12" r="10" />
        <path d="m9 12 2 2 4-4" />
      </svg>
    );
  }

  if (tone === 'warning') {
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden="true"
        className={styles.bannerIcon}
      >
        <circle cx="12" cy="12" r="10" />
        <path d="M12 6v6l4 2" />
      </svg>
    );
  }

  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
      className={styles.bannerIcon}
    >
      <circle cx="12" cy="12" r="10" />
      <path d="M12 8v4" />
      <path d="M12 16h.01" />
    </svg>
  );
}

const TONE_CLASS: Record<BannerTone, string> = {
  error: styles.bannerError,
  warning: styles.bannerWarning,
  success: styles.bannerSuccess,
  info: styles.bannerInfo,
};

export function AuthBanner({ tone, title, message, action }: AuthBannerProps) {
  const role = tone === 'error' || tone === 'warning' ? 'alert' : 'status';

  return (
    <div role={role} className={`${styles.banner} ${TONE_CLASS[tone]}`}>
      <BannerIcon tone={tone} />
      <div className={styles.bannerBody}>
        {title ? <span className={styles.bannerTitle}>{title}</span> : null}
        <span className={styles.bannerText}>{message}</span>
        {action ? <div className={styles.bannerAction}>{action}</div> : null}
      </div>
    </div>
  );
}
