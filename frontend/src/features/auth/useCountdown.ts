import { useCallback, useEffect, useState } from 'react';

export function useCountdown(initialSeconds = 0) {
  const [secondsLeft, setSecondsLeft] = useState(
    Math.max(0, Math.floor(initialSeconds)),
  );

  useEffect(() => {
    if (secondsLeft <= 0) {
      return undefined;
    }
    const timerId = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [secondsLeft]);

  const start = useCallback((seconds = 60) => {
    setSecondsLeft(Math.max(0, Math.floor(seconds)));
  }, []);

  const formatted = `00:${String(secondsLeft).padStart(2, '0')}`;

  return { secondsLeft, formatted, start };
}
