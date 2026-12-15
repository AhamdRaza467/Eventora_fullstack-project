import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { AuthBanner } from '../auth/components/AuthBanner';
import { formatPricePkr } from '../events/events.formatters';
import { submitMockPaymentCallback } from '../orders/orders.api';
import afterhours from '../../styles/Afterhours.module.css';
import styles from './Checkout.module.css';

export function MockPaymentPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const merchantRef = searchParams.get('merchantRef') ?? '';
  const orderId = searchParams.get('orderId') ?? '';
  const eventTitle = searchParams.get('eventTitle') ?? 'Event Ticket Order';
  const amountPaisaRaw = Number.parseInt(
    searchParams.get('amountPaisa') ?? '0',
    10,
  );
  const currency = searchParams.get('currency') ?? 'PKR';
  const sig = searchParams.get('sig') ?? '';

  const [busyOutcome, setBusyOutcome] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const validParams =
    Boolean(merchantRef) &&
    Boolean(orderId) &&
    Number.isInteger(amountPaisaRaw) &&
    amountPaisaRaw > 0 &&
    Boolean(sig);

  async function handleOutcome(
    outcome: 'SUCCESSFUL' | 'PENDING' | 'FAILED' | 'EXPIRED',
  ) {
    if (!validParams || busyOutcome) return;
    setErrorMsg(null);
    setBusyOutcome(outcome);
    try {
      await submitMockPaymentCallback({
        merchantRef,
        outcome,
        amountPaisa: amountPaisaRaw,
        currency,
        sig,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['orders'] }),
        queryClient.invalidateQueries({ queryKey: ['tickets'] }),
        queryClient.invalidateQueries({ queryKey: ['notifications'] }),
        queryClient.invalidateQueries({ queryKey: ['events', 'public'] }),
      ]);
      await queryClient.refetchQueries({
        queryKey: ['orders', 'detail', orderId],
        exact: true,
      });
      navigate(`/orders/${orderId}`, { replace: true });
    } catch (error) {
      setErrorMsg(parseApiError(error).message);
    } finally {
      setBusyOutcome(null);
    }
  }

  return (
    <section className={`${afterhours.theme} ${styles.page}`}>
      <div className={styles.mockShell}>
        <div className={`${styles.card} ${styles.mockCard}`}>
          <header className={styles.providerHeading}>
            <span className={styles.kicker}>MOCK PAYMENT PROVIDER</span>
            <h1 className={styles.title}>Hosted Payment Simulation</h1>
            <p className={styles.muted}>
              Simulated checkout gateway for development and automated testing.
              Authoritative order status is confirmed server-side via signed
              provider verification.
            </p>
          </header>
          <div className={styles.providerBody}>
            {!validParams ? (
              <AuthBanner
                tone="error"
                title="Invalid Payment Session"
                message="Required signed payment parameters are missing or malformed."
              />
            ) : (
              <>
                {errorMsg ? (
                  <AuthBanner tone="error" message={errorMsg} />
                ) : null}

                <dl className={styles.dl}>
                  <div className={styles.dlRow}>
                    <dt className={styles.muted}>Event</dt>
                    <dd>
                      <strong>{eventTitle}</strong>
                    </dd>
                  </div>
                  <div className={styles.dlRow}>
                    <dt className={styles.muted}>Merchant reference</dt>
                    <dd className={styles.mono}>{merchantRef}</dd>
                  </div>
                  <div className={styles.dlRow}>
                    <dt className={styles.muted}>Amount</dt>
                    <dd className={styles.priceValue}>
                      {formatPricePkr(amountPaisaRaw)}
                    </dd>
                  </div>
                </dl>

                <div className={styles.mockActions}>
                  <button
                    type="button"
                    disabled={Boolean(busyOutcome)}
                    onClick={() => void handleOutcome('SUCCESSFUL')}
                    className={styles.primaryBtn}
                  >
                    {busyOutcome === 'SUCCESSFUL'
                      ? 'Confirming…'
                      : 'Simulate Success'}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busyOutcome)}
                    onClick={() => void handleOutcome('PENDING')}
                    className={styles.secondaryBtn}
                  >
                    {busyOutcome === 'PENDING'
                      ? 'Submitting…'
                      : 'Simulate Pending'}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busyOutcome)}
                    onClick={() => void handleOutcome('FAILED')}
                    className={styles.secondaryBtn}
                  >
                    {busyOutcome === 'FAILED'
                      ? 'Submitting…'
                      : 'Simulate Failure'}
                  </button>
                </div>
              </>
            )}

            {orderId ? (
              <Link to={`/orders/${orderId}`} className={styles.backLink}>
                Return to Order Status →
              </Link>
            ) : (
              <Link to="/orders" className={styles.backLink}>
                Back to My Orders
              </Link>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
