import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { fetchMyTicket } from './tickets.api';
import type { TicketStatus } from './tickets.types';
import {
  refreshTicketDocument,
  TICKET_DOCUMENT_FILENAME,
} from './ticket-document';
import styles from './TicketExport.module.css';
import {
  canShareTicketFile,
  createTicketShareFile,
  isPreparedShareCurrent,
  isShareCancellation,
  PREPARED_SHARE_LIFETIME_MS,
  shareTicketFile,
  TICKET_SHARE_UNAVAILABLE,
  type PreparedTicketShare,
} from './ticket-share';

type ExportAction = 'download' | 'print' | 'share';

export function TicketExportActions({
  ticketId,
  status,
}: {
  ticketId: string;
  status: TicketStatus;
}) {
  const queryClient = useQueryClient();
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const printController = useRef<AbortController | null>(null);
  const actionButtons = useRef<
    Partial<Record<ExportAction, HTMLButtonElement | null>>
  >({});
  const lastAction = useRef<ExportAction | null>(null);
  const [busy, setBusy] = useState<ExportAction | null>(null);
  const [failure, setFailure] = useState<{
    action: ExportAction;
    message: string;
  } | null>(null);
  const [feedback, setFeedback] = useState('');
  const [preparedShare, setPreparedShare] =
    useState<PreparedTicketShare | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      printController.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!busy && lastAction.current && status === 'ISSUED') {
      actionButtons.current[lastAction.current]?.focus({ preventScroll: true });
    }
  }, [busy, status]);

  useEffect(() => {
    if (!preparedShare) return;
    const clearPrepared = () => {
      if (inFlight.current) return;
      setPreparedShare(null);
      setFeedback(
        'Prepared PDF cleared. Tap Share Ticket to check the latest status and prepare it again.',
      );
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') clearPrepared();
    };
    const timer = window.setTimeout(
      clearPrepared,
      Math.max(
        0,
        PREPARED_SHARE_LIFETIME_MS - (Date.now() - preparedShare.preparedAt),
      ),
    );
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', clearPrepared);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', clearPrepared);
    };
  }, [preparedShare]);

  async function exportTicket(action: ExportAction) {
    if (inFlight.current || status !== 'ISSUED') return;
    inFlight.current = true;
    lastAction.current = action;
    setPreparedShare(null);
    setBusy(action);
    setFailure(null);
    setFeedback('Checking your latest ticket status…');
    try {
      if (
        action === 'share' &&
        (typeof navigator.share !== 'function' ||
          typeof navigator.canShare !== 'function')
      ) {
        setFeedback(TICKET_SHARE_UNAVAILABLE);
        return;
      }
      const model = await refreshTicketDocument(
        ticketId,
        fetchMyTicket,
        (fresh) => {
          if (mounted.current)
            queryClient.setQueryData(['tickets', 'detail', ticketId], fresh);
        },
      );
      if (!mounted.current) return;

      if (action !== 'print') {
        setFeedback('Preparing your PDF…');
        const { createTicketPdf, loadTicketPdfFonts } =
          await import('./ticket-pdf');
        const fonts = await loadTicketPdfFonts();
        if (!mounted.current) return;
        const blob = await createTicketPdf(model, fonts);
        if (!mounted.current) return;
        if (action === 'share') {
          const file = createTicketShareFile(blob);
          if (!canShareTicketFile(file)) {
            setFeedback(TICKET_SHARE_UNAVAILABLE);
          } else if (document.visibilityState !== 'visible') {
            setFeedback(
              'Return to this page and tap Share Ticket to prepare it again.',
            );
          } else {
            setPreparedShare({ file, preparedAt: Date.now() });
            setFeedback(
              'PDF ready. Tap Share PDF now to choose an app on your device.',
            );
          }
          return;
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = TICKET_DOCUMENT_FILENAME;
        document.body.append(link);
        link.click();
        link.remove();
        // Allow the browser time to start reading the blob, then release it.
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        setFeedback('PDF download requested. Keep your ticket QR private.');
      } else {
        setFeedback('Preparing your print document…');
        const { printTicketDocument } = await import('./ticket-print');
        if (!mounted.current) return;
        printController.current = new AbortController();
        await printTicketDocument(model, printController.current.signal);
        if (mounted.current)
          setFeedback(
            'Print request finished. You can print again or download the PDF.',
          );
      }
    } catch (error) {
      if (mounted.current) {
        setFeedback('');
        setFailure({
          action,
          message:
            error instanceof Error && !('isAxiosError' in error)
              ? error.message
              : 'We could not refresh your ticket. Nothing was exported. Check your connection and try again.',
        });
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(null);
    }
  }

  async function sharePreparedTicket() {
    if (inFlight.current || status !== 'ISSUED' || !preparedShare) return;
    if (
      !isPreparedShareCurrent(preparedShare) ||
      document.visibilityState !== 'visible'
    ) {
      setPreparedShare(null);
      setFeedback(
        'Tap Share Ticket to check the latest status and prepare the PDF again.',
      );
      return;
    }
    inFlight.current = true;
    lastAction.current = 'share';
    setBusy('share');
    setFailure(null);
    setFeedback('Opening your device’s share options…');
    try {
      // No network, PDF generation, import, or timer before this native call.
      await shareTicketFile(preparedShare.file);
      if (mounted.current) setFeedback('Share request completed.');
    } catch (error) {
      if (!mounted.current) return;
      if (isShareCancellation(error)) {
        setFeedback(
          'Share sheet closed. You can try again or download the PDF.',
        );
      } else {
        setFeedback('');
        setFailure({
          action: 'share',
          message:
            'Your device could not share this PDF. Use Download PDF or prepare sharing again.',
        });
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) {
        setPreparedShare(null);
        setBusy(null);
      }
    }
  }

  const disabled = Boolean(busy) || status !== 'ISSUED';

  return (
    <section
      className={styles.exports}
      aria-labelledby="ticket-export-heading"
      aria-busy={Boolean(busy)}
    >
      <div>
        <h2 id="ticket-export-heading" className={styles.heading}>
          Take your ticket with you
        </h2>
        <p id="ticket-export-help" className={styles.help}>
          {status === 'ISSUED'
            ? 'Save, print, or share a PDF for the gate. We check the latest ticket status before preparing each export.'
            : 'QR downloads, printing, and sharing are available only for issued tickets.'}
        </p>
      </div>
      <div className={styles.actions}>
        <button
          type="button"
          ref={(node) => {
            actionButtons.current.download = node;
          }}
          className={styles.primary}
          disabled={disabled}
          aria-describedby="ticket-export-help"
          onClick={() => void exportTicket('download')}
        >
          {busy === 'download' ? 'Preparing PDF…' : 'Download PDF'}
        </button>
        <button
          type="button"
          ref={(node) => {
            actionButtons.current.print = node;
          }}
          className={styles.secondary}
          disabled={disabled}
          aria-describedby="ticket-export-help"
          onClick={() => void exportTicket('print')}
        >
          {busy === 'print' ? 'Preparing print…' : 'Print Ticket'}
        </button>
        <button
          type="button"
          ref={(node) => {
            actionButtons.current.share = node;
          }}
          className={styles.secondary}
          disabled={disabled}
          aria-describedby="ticket-export-help ticket-share-help"
          onClick={() => {
            if (preparedShare) void sharePreparedTicket();
            else void exportTicket('share');
          }}
        >
          {busy === 'share'
            ? preparedShare
              ? 'Opening share sheet…'
              : 'Preparing share…'
            : preparedShare
              ? 'Share PDF now'
              : 'Share Ticket'}
        </button>
      </div>
      <p id="ticket-share-help" className={styles.help}>
        Sharing prepares a PDF first. A second tap opens your device’s share
        sheet. If file sharing is unavailable, use Download PDF.
      </p>
      <p className={styles.help}>
        For a clean print, turn off browser headers and footers in the print
        dialog.
      </p>
      <p className={styles.feedback} role="status" aria-live="polite">
        {feedback}
      </p>
      {failure ? (
        <div className={styles.error} role="alert">
          <p>{failure.message}</p>
          {status === 'ISSUED' ? (
            <button
              type="button"
              className={styles.retry}
              disabled={Boolean(busy)}
              onClick={() => void exportTicket(failure.action)}
            >
              Try {failure.action} again
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
