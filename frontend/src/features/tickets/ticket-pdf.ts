import {
  TICKET_ENTRY_NOTE,
  TICKET_STATUS_NOTE,
  type TicketDocument,
} from './ticket-document.ts';

export interface TicketPdfFonts {
  body: string;
  heading: string;
}

// Font files are local public assets; neither fonts nor ticket data go to a PDF service.
export async function loadTicketPdfFonts(): Promise<TicketPdfFonts> {
  async function readFont(url: URL): Promise<string> {
    const response = await fetch(url);
    if (!response.ok)
      throw new Error('Ticket fonts could not load. Please try again.');
    const bytes = new Uint8Array(await response.arrayBuffer());
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 8192) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
    }
    return btoa(binary);
  }
  const [body, heading] = await Promise.all([
    readFont(new URL('./assets/DMSans-Regular.ttf', import.meta.url)),
    readFont(new URL('./assets/SpaceGrotesk-SemiBold.ttf', import.meta.url)),
  ]);
  return { body, heading };
}

export async function createTicketPdf(
  model: TicketDocument,
  fonts: TicketPdfFonts,
): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({
    unit: 'mm',
    format: 'a4',
    compress: true,
    putOnlyUsedFonts: true,
  });
  pdf.addFileToVFS('TicketBody.ttf', fonts.body);
  pdf.addFont('TicketBody.ttf', 'TicketBody', 'normal');
  pdf.addFileToVFS('TicketHeading.ttf', fonts.heading);
  pdf.addFont('TicketHeading.ttf', 'TicketHeading', 'normal');
  pdf.setProperties({
    title: 'Eventora Ticket',
    creator: 'Eventora',
    subject: 'Event admission ticket',
  });

  const ink = '#25173e';
  const muted = '#655e74';
  const violet = '#5a36cd';
  let y = 29;
  let page = 1;

  function pageChrome() {
    pdf.setFillColor(violet);
    pdf.rect(16, 15, 7, 1.5, 'F');
    pdf.setFont('TicketHeading', 'normal').setFontSize(19).setTextColor(ink);
    pdf.text('eventora', 26, 20);
    pdf.setFont('TicketBody', 'normal').setFontSize(8).setTextColor(muted);
    pdf.text('YOUR EVENT. YOUR MOMENT.', 194, 19, { align: 'right' });
    pdf.setDrawColor('#d8d3e2').setLineWidth(0.3).line(16, 26, 194, 26);
    pdf.setFontSize(8);
    pdf.text(`Eventora | Admission ticket | ${page}`, 16, 284);
    pdf.text('Keep your QR private.', 194, 284, { align: 'right' });
    if (page > 1) pdf.text(`Ticket reference: ${model.reference}`, 16, 32);
  }

  function ensureSpace(height: number) {
    if (y + height <= 271) return;
    pdf.addPage();
    page++;
    pageChrome();
    y = 35;
  }

  function text(value: string, size: number, heading = false, color = ink) {
    const family = heading ? 'TicketHeading' : 'TicketBody';
    pdf.setFont(family, 'normal').setFontSize(size).setTextColor(color);
    // Fail clearly instead of silently replacing unsupported names with missing glyphs.
    const font = pdf.getFont().metadata as {
      characterToGlyph: (codePoint: number) => number;
    };
    for (const character of value) {
      if (
        !/\s/.test(character) &&
        !font.characterToGlyph(character.codePointAt(0)!)
      ) {
        throw new Error(
          'This ticket contains characters the PDF font cannot display accurately. Please use Print Ticket instead.',
        );
      }
    }
    const lines: string[] = pdf.splitTextToSize(
      value.replace(/\r\n?/g, '\n'),
      172,
    );
    const lineHeight = size * 0.3528 * 1.35;
    for (const line of lines) {
      ensureSpace(lineHeight);
      pdf.setFont(family, 'normal').setFontSize(size).setTextColor(color);
      pdf.text(line, 19, y + size * 0.3528);
      y += lineHeight;
    }
  }

  function field(label: string, value: string) {
    ensureSpace(19);
    text(label.toUpperCase(), 8, false, muted);
    y += 1;
    text(value, 12);
    y += 6;
  }

  pageChrome();
  y = 36;
  text('ADMISSION / ' + model.statusLabel.toUpperCase(), 9, false, violet);
  y += 5;
  text(model.eventTitle, 26, true);
  y += 9;
  field('Date & time', model.schedule);
  field('Venue', model.venue);
  field('Attendee', model.attendeeName);
  field('Ticket tier', model.ticketTier);

  ensureSpace(77);
  pdf.setDrawColor('#d8d3e2').line(16, y, 194, y);
  y += 6;
  const qrSize = 52;
  const qrX = 79;
  const scale = qrSize / model.qr.size;
  pdf.setFillColor('#ffffff').rect(qrX, y, qrSize, qrSize, 'F');
  pdf.setFillColor('#000000');
  for (const run of model.qr.runs) {
    pdf.rect(
      qrX + run.x * scale,
      y + run.y * scale,
      run.width * scale,
      scale,
      'F',
    );
  }
  y += 55;
  text(TICKET_ENTRY_NOTE, 9, false, muted);
  y += 7;
  field('Ticket reference', model.reference);
  field('Issued', model.issuedAt);
  text(TICKET_STATUS_NOTE, 8, false, muted);

  return pdf.output('blob');
}
