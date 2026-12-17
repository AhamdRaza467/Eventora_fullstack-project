import {
  TICKET_ENTRY_NOTE,
  TICKET_STATUS_NOTE,
  ticketQrSvg,
  type TicketDocument,
} from './ticket-document.ts';

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        character
      ]!,
  );
}

export function createTicketPrintHtml(model: TicketDocument): string {
  const field = (label: string, value: string, wide = false) =>
    `<div class="field${wide ? ' wide' : ''}"><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`;
  const bodyFont = new URL('./assets/DMSans-Regular.ttf', import.meta.url).href;
  const headingFont = new URL(
    './assets/SpaceGrotesk-SemiBold.ttf',
    import.meta.url,
  ).href;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Eventora Ticket</title><style>
    @font-face{font-family:TicketBody;src:url("${bodyFont}") format("truetype");font-display:swap}
    @font-face{font-family:TicketHeading;src:url("${headingFont}") format("truetype");font-display:swap}
    @page{size:A4;margin:15mm}
    *{box-sizing:border-box}body{margin:0;background:#fff;color:#25173e;font:11pt/1.5 TicketBody,Arial,sans-serif}
    article{max-width:180mm;margin:0 auto;overflow-wrap:anywhere}
    header{display:flex;align-items:center;justify-content:space-between;gap:6mm;border-bottom:0.3mm solid #d8d3e2;padding-bottom:5mm}
    .brand{font:22pt TicketHeading,Arial,sans-serif;letter-spacing:-1pt}.brand::before{content:"";display:inline-block;width:7mm;height:1.5mm;background:#5a36cd;margin-right:3mm;vertical-align:middle}
    .tagline{font-size:8pt;color:#655e74;letter-spacing:0.5pt;text-align:right}
    .status{margin:8mm 0 3mm;color:#5a36cd;font-size:9pt;letter-spacing:0.7pt;text-transform:uppercase}
    h1{font:26pt/1.15 TicketHeading,Arial,sans-serif;letter-spacing:-0.7pt;margin:0 0 8mm}
    dl{display:grid;grid-template-columns:1fr 1fr;gap:5mm 8mm;margin:0}.wide{grid-column:1/-1}
    .field{break-inside:avoid}dt{font-size:8pt;text-transform:uppercase;letter-spacing:0.4pt;color:#655e74;margin-bottom:1mm}dd{margin:0;font-size:12pt}
    .entry{border-top:0.3mm solid #d8d3e2;margin-top:7mm;padding-top:5mm;text-align:center;break-inside:avoid}
    .entry svg{width:52mm;height:52mm;display:block;margin:0 auto 3mm}.entry p{max-width:145mm;margin:0 auto;font-size:9pt;color:#655e74}
    .reference{margin-top:6mm;font-size:9pt;break-inside:avoid}.reference dd{font-size:10pt}.issued{margin-top:3mm;font-size:8pt;color:#655e74}
    footer{border-top:0.3mm solid #d8d3e2;margin-top:6mm;padding-top:3mm;font-size:8pt;color:#655e74}
    @media print{nav,button,[data-print-hidden]{display:none!important}body{background:#fff}*{animation:none!important;transition:none!important}}
  </style></head><body><article aria-label="Eventora admission ticket"><header><span class="brand">eventora</span><span class="tagline">YOUR EVENT. YOUR MOMENT.</span></header>
    <p class="status">Admission / ${escapeHtml(model.statusLabel)}</p><h1>${escapeHtml(model.eventTitle)}</h1>
    <dl>${field('Date &amp; time', model.schedule, true)}${field('Venue', model.venue, true)}${field('Attendee', model.attendeeName)}${field('Ticket tier', model.ticketTier)}</dl>
    <section class="entry" aria-label="Gate entry QR">${ticketQrSvg(model.qr)}<p>${TICKET_ENTRY_NOTE}</p></section>
    <dl class="reference">${field('Ticket reference', model.reference)}</dl><p class="issued">Issued: ${escapeHtml(model.issuedAt)}</p>
    <footer>${TICKET_STATUS_NOTE} Keep your QR private.</footer>
  </article></body></html>`;
}

/** Isolated print document: application chrome is never part of the print tree. */
export function printTicketDocument(
  model: TicketDocument,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Print cancelled.', 'AbortError'));
      return;
    }
    const frame = document.createElement('iframe');
    frame.title = 'Eventora ticket print document';
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText =
      'position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0;pointer-events:none';
    let printStarted = false;
    const previousFocus = document.activeElement;
    const cleanup = () => {
      window.clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
      frame.remove();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected)
        previousFocus.focus({ preventScroll: true });
    };
    const abort = () => {
      cleanup();
      reject(new DOMException('Print cancelled.', 'AbortError'));
    };
    const timeout = window.setTimeout(() => {
      cleanup();
      if (printStarted) resolve();
      else
        reject(
          new Error('The print document could not load. Please try again.'),
        );
    }, 120_000);
    signal?.addEventListener('abort', abort, { once: true });
    frame.addEventListener(
      'load',
      () => {
        void (async () => {
          try {
            const printWindow = frame.contentWindow;
            const printDocument = frame.contentDocument;
            if (!printWindow || !printDocument)
              throw new Error(
                'Unable to open the print document. Please try again.',
              );
            await printDocument.fonts.ready;
            if (!frame.isConnected) return;
            printWindow.addEventListener(
              'afterprint',
              () => {
                cleanup();
                resolve();
              },
              { once: true },
            );
            printStarted = true;
            printWindow.focus();
            printWindow.print();
          } catch {
            cleanup();
            reject(
              new Error(
                'Printing is unavailable in this browser. Please download the PDF or try again.',
              ),
            );
          }
        })();
      },
      { once: true },
    );
    frame.srcdoc = createTicketPrintHtml(model);
    document.body.append(frame);
  });
}
