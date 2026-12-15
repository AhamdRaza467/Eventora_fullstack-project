import { useQuery } from '@tanstack/react-query';
import { Html5Qrcode } from 'html5-qrcode';
import {
  type ChangeEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { Link, useParams } from 'react-router-dom';
import { parseApiError } from '../../api/api-errors';
import { formatCheckinScanResult } from '../../utils/status-labels';
import { AuthBanner } from '../auth/components/AuthBanner';
import {
  formatEventDateRange,
  formatEventDateTime,
} from '../events/events.formatters';
import afterhours from '../../styles/Afterhours.module.css';
import { OrganizationLoading } from '../org-dashboard/OrganizationLoading';
import styles from './Scanner.module.css';
import { fetchMyAssignedScannerEvent, scanTicketQr } from './checkin.api';
import type { CheckinScanResult, ScanQrResponse } from './checkin.types';
import { describeScanWindow } from './checkin.utils';

interface ScanHistoryEntry {
  id: string;
  scannedAt: string;
  response: ScanQrResponse;
}

function getResultCardStyle(result: CheckinScanResult): string {
  if (result === 'VALID') return styles.resultCardValid;
  if (result === 'ALREADY_USED') return styles.resultCardWarning;
  return styles.resultCardError;
}

function getResultHeadline(response: ScanQrResponse): string {
  switch (response.result) {
    case 'VALID':
      return 'Valid Ticket — Checked In';
    case 'ALREADY_USED':
      return 'Already Used';
    case 'WRONG_EVENT':
      return 'Wrong Event';
    case 'NOT_ELIGIBLE':
      return 'Ticket Not Eligible';
    case 'NOT_ASSIGNED':
      return 'Not Assigned';
    case 'INVALID':
    default:
      return 'Invalid QR Credential';
  }
}

export function ScannerEventScanPage() {
  const { eventId = '' } = useParams();
  const readerDomId = `eventora-qr-reader-${useId().replaceAll(':', '')}`;
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const inFlightRef = useRef(false);
  const lastDecodedRef = useRef<{ value: string; at: number } | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualQr, setManualQr] = useState('');
  const [scanBusy, setScanBusy] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [latestResult, setLatestResult] = useState<ScanQrResponse | null>(null);
  const [history, setHistory] = useState<ScanHistoryEntry[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const assignedQuery = useQuery({
    queryKey: ['scanner', 'events', 'detail', eventId],
    queryFn: () => fetchMyAssignedScannerEvent(eventId),
    enabled: Boolean(eventId),
    retry: false,
  });

  const matchedAssignment = assignedQuery.data;
  const windowInfo = matchedAssignment
    ? describeScanWindow(matchedAssignment.event, nowMs)
    : null;

  const submitQrCredential = useCallback(
    async (qrValue: string) => {
      if (!eventId || inFlightRef.current) return;
      inFlightRef.current = true;
      setScanBusy(true);
      setRequestError(null);
      try {
        const res = await scanTicketQr({ eventId, qrValue });
        setLatestResult(res);
        setHistory((prev) => [
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            scannedAt: new Date().toISOString(),
            response: res,
          },
          ...prev.slice(0, 14),
        ]);
      } catch (error) {
        setRequestError(parseApiError(error).message);
      } finally {
        inFlightRef.current = false;
        setScanBusy(false);
      }
    },
    [eventId],
  );

  const stopCamera = useCallback(async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;
    if (instance) {
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
      } catch {
        // Ignore teardown race when camera stream already closed.
      }
      try {
        instance.clear();
      } catch {
        // Ignore DOM cleanup errors.
      }
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, [stopCamera]);

  async function handleStartCamera() {
    if (cameraActive) return;
    setCameraError(null);
    try {
      const qr = new Html5Qrcode(readerDomId, false);
      scannerRef.current = qr;
      await qr.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (decodedText) => {
          const now = Date.now();
          const last = lastDecodedRef.current;
          if (
            inFlightRef.current ||
            (last && last.value === decodedText && now - last.at < 3500)
          ) {
            return;
          }
          lastDecodedRef.current = { value: decodedText, at: now };
          void submitQrCredential(decodedText);
        },
        undefined,
      );
      setCameraActive(true);
    } catch (error) {
      await stopCamera();
      setCameraError(
        error instanceof Error
          ? error.message
          : 'Unable to access device camera. Use QR image upload or manual entry below.',
      );
    }
  }

  async function handleImageUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCameraError(null);
    setRequestError(null);
    const fileScanner = scannerRef.current ?? new Html5Qrcode(readerDomId, false);
    try {
      const decoded = await fileScanner.scanFile(file, false);
      await submitQrCredential(decoded);
    } catch {
      setCameraError('Could not decode a valid QR code from that image.');
    }
  }

  async function handleManualSubmit(e: FormEvent) {
    e.preventDefault();
    if (!manualQr.trim() || scanBusy) return;
    await submitQrCredential(manualQr);
  }

  return (
    <section className={`${afterhours.theme} ${styles.page}`}>
      <header className={`${styles.headerRow} ${styles.pageHeading}`}>
        <div>
          <Link to="/scanner" className={styles.backLink}>
            ← Back to Assigned Events
          </Link>
          <span className={styles.kicker}>ONLINE QR CHECK-IN</span>
          <h1 className={styles.title}>
            {matchedAssignment
              ? matchedAssignment.event.title
              : 'Event Check-in Scanner'}
          </h1>
          {matchedAssignment ? (
            <p className={styles.subtitle}>
              {matchedAssignment.organizationName} ·{' '}
              {matchedAssignment.event.venue} ·{' '}
              {formatEventDateRange(
                matchedAssignment.event.startTime,
                matchedAssignment.event.endTime,
              )}
            </p>
          ) : (
            <p className={styles.subtitle}>
              Event ID: <span className={styles.mono}>{eventId}</span>
            </p>
          )}
        </div>

        {windowInfo ? (
          <span
            className={
              windowInfo.tone === 'open'
                ? styles.badgePaid
                : windowInfo.tone === 'pending'
                  ? styles.badgePending
                  : styles.badgeExpired
            }
          >
            {windowInfo.label}
          </span>
        ) : null}
      </header>

      {assignedQuery.isLoading ? (
        <OrganizationLoading message="Loading scanner assignment…" />
      ) : null}

      {assignedQuery.isError ? (
        <AuthBanner
          tone="warning"
          title="No Active Scanner Assignment"
          message={parseApiError(assignedQuery.error).message}
          action={
            <Link to="/scanner" className={styles.secondaryBtn}>
              ← Back to Assigned Events
            </Link>
          }
        />
      ) : null}

      {matchedAssignment?.event.status === 'CANCELLED' ? (
        <AuthBanner
          tone="error"
          title="Event Cancelled"
          message="This event is cancelled. All scans will return NOT_ELIGIBLE."
        />
      ) : null}

      {requestError ? <AuthBanner tone="error" message={requestError} /> : null}
      {cameraError ? <AuthBanner tone="warning" message={cameraError} /> : null}

      <div className={styles.layoutGrid}>
        <div className={`${styles.card} ${styles.cameraCard}`}>
          <div className={styles.headerRow}>
            <div>
              <h2 className={styles.sectionTitle}>Camera &amp; QR Input</h2>
              <p className={styles.helperText}>
                Online verification only. Check the attendee&apos;s student card
                against the verified ticket details.
              </p>
            </div>
            <div className={styles.cameraControls}>
              {cameraActive ? (
                <button
                  type="button"
                  onClick={() => void stopCamera()}
                  className={styles.secondaryBtn}
                >
                  Stop Camera
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleStartCamera()}
                  className={styles.primaryBtn}
                >
                  Start Camera Scan
                </button>
              )}
              <label className={`${styles.secondaryBtn} ${styles.fileControl}`}>
                Scan QR Image
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleImageUpload(e)}
                  className={styles.fileInput}
                />
              </label>
            </div>
          </div>

          <div
            className={`${styles.scannerViewport} ${cameraActive ? styles.cameraLive : ''}`}
          >
            <div id={readerDomId} className={styles.reader} />
            {!cameraActive ? (
              <p className={styles.pausedHint}>
                Camera preview paused. Click &ldquo;Start Camera Scan&rdquo;,
                upload a QR image, or enter a QR credential below.
              </p>
            ) : null}
          </div>

          <form
            onSubmit={(e) => void handleManualSubmit(e)}
            aria-busy={scanBusy}
            className={styles.inlineForm}
          >
            <label className={styles.inlineField}>
              <span className={styles.labelText}>
                Manual QR credential fallback
              </span>
              <input
                type="text"
                maxLength={512}
                placeholder="ticket-uuid.hmac-signature"
                value={manualQr}
                onChange={(e) => setManualQr(e.target.value)}
                className={`${styles.input} ${styles.mono}`}
              />
            </label>
            <button
              type="submit"
              disabled={scanBusy || !manualQr.trim()}
              className={styles.primaryBtn}
            >
              {scanBusy ? 'Verifying…' : 'Verify & Check In'}
            </button>
          </form>
        </div>

        <aside
          className={styles.summaryCard}
          aria-labelledby="scanner-result-title"
          aria-busy={scanBusy}
        >
          <h2 id="scanner-result-title" className={styles.sectionTitle}>
            Latest Scan Result
          </h2>

          {!latestResult ? (
            <p className={styles.muted}>
              Scan a ticket QR code to view live check-in verification status.
            </p>
          ) : (
            <div
              className={getResultCardStyle(latestResult.result)}
              role="status"
              aria-live="polite"
              aria-atomic="true"
            >
              <span className={styles.resultCode}>
                {formatCheckinScanResult(latestResult.result)}
              </span>
              <div className={styles.resultHeadline}>
                {getResultHeadline(latestResult)}
              </div>

              {latestResult.result === 'VALID' && latestResult.ticket ? (
                <>
                  <dl className={styles.dl}>
                    <div className={styles.dlRow}>
                      <dt>Attendee</dt>
                      <dd>
                        <strong>{latestResult.ticket.attendeeName}</strong>
                      </dd>
                    </div>
                    <div className={styles.dlRow}>
                      <dt>Ticket tier</dt>
                      <dd>{latestResult.ticket.ticketTypeName}</dd>
                    </div>
                    <div className={styles.dlRow}>
                      <dt>Purchaser roll #</dt>
                      <dd className={styles.mono}>
                        {latestResult.ticket.purchaserRollNumber ??
                          'Not provided'}
                      </dd>
                    </div>
                    {latestResult.checkedInAt ? (
                      <div className={styles.dlRow}>
                        <dt>Checked in</dt>
                        <dd className={styles.mono}>
                          {formatEventDateTime(latestResult.checkedInAt)}
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                  <p className={styles.identityNote}>
                    Confirm the attendee&apos;s student card matches the holder
                    details before admitting entry.
                  </p>
                </>
              ) : null}

              {latestResult.result === 'ALREADY_USED' ? (
                <dl className={styles.dl}>
                  {latestResult.checkedInAt ? (
                    <div className={styles.dlRow}>
                      <dt>Previously scanned</dt>
                      <dd className={styles.mono}>
                        {formatEventDateTime(latestResult.checkedInAt)}
                      </dd>
                    </div>
                  ) : null}
                  {latestResult.scannerName ? (
                    <div className={styles.dlRow}>
                      <dt>Checked in by</dt>
                      <dd>{latestResult.scannerName}</dd>
                    </div>
                  ) : null}
                </dl>
              ) : null}

              {latestResult.result === 'INVALID' ? (
                <p className={styles.resultMessage}>
                  Signature mismatch or unrecognized ticket credential.
                </p>
              ) : null}
              {latestResult.result === 'WRONG_EVENT' ? (
                <p className={styles.resultMessage}>
                  This valid ticket belongs to a different Eventora event.
                </p>
              ) : null}
              {latestResult.result === 'NOT_ELIGIBLE' ? (
                <p className={styles.resultMessage}>
                  Ticket is voided, event is not published, or scan is outside
                  the 2-hour pre-start to event-end window.
                </p>
              ) : null}
              {latestResult.result === 'NOT_ASSIGNED' ? (
                <p className={styles.resultMessage}>
                  Your account no longer has an active scanner assignment for
                  this event.
                </p>
              ) : null}
            </div>
          )}

          {history.length > 0 ? (
            <div className={styles.history}>
              <h3 className={styles.sectionTitle}>
                Recent Session Scans ({history.length})
              </h3>
              <ul className={styles.scanLogList}>
                {history.map((entry) => (
                  <li key={entry.id} className={styles.scanLogItem}>
                    <div>
                      <strong>
                        {formatCheckinScanResult(entry.response.result)}
                      </strong>
                      {entry.response.ticket ? (
                        <div className={styles.helperText}>
                          {entry.response.ticket.attendeeName} (
                          {entry.response.ticket.ticketTypeName})
                        </div>
                      ) : entry.response.scannerName ? (
                        <div className={styles.helperText}>
                          Used by {entry.response.scannerName}
                        </div>
                      ) : null}
                    </div>
                    <time
                      dateTime={entry.scannedAt}
                      className={styles.helperText}
                    >
                      {new Date(entry.scannedAt).toLocaleTimeString()}
                    </time>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </aside>
      </div>
    </section>
  );
}
