import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import QRCode from 'qrcode';
import {
  createTicketDocument,
  refreshTicketDocument,
  ticketQrSvg,
  TICKET_DOCUMENT_FILENAME,
} from '../src/features/tickets/ticket-document.ts';
import {
  createTicketPrintHtml,
  printTicketDocument,
} from '../src/features/tickets/ticket-print.ts';
import { createTicketPdf } from '../src/features/tickets/ticket-pdf.ts';

// Deliberately invalid, local-only fixture. Never submitted to an API or scanner.
export const ticketFixture = {
  id: '00000000-0000-4000-8000-000000000001',
  orderId: '00000000-0000-4000-8000-000000000002',
  eventId: '00000000-0000-4000-8000-000000000003',
  eventTitle: 'TEST FIXTURE - Not valid for entry',
  eventStartTime: '2027-01-15T05:00:00.000Z',
  eventEndTime: '2027-01-15T12:00:00.000Z',
  venue: 'Test venue & hall',
  eventStatus: 'PUBLISHED',
  ticketTypeName: 'Test admission',
  attendeeName: 'Test Attendee',
  status: 'ISSUED',
  qrValue: '00000000-0000-4000-8000-000000000001.fixture-not-a-valid-signature',
  checkedInAt: null,
  createdAt: '2026-12-17T05:00:00.000Z',
};

test('both exports use accurate ticket fields, Pakistan time, and the exact supplied QR encoding', () => {
  const model = createTicketDocument(ticketFixture);
  assert.equal(model.reference, ticketFixture.id);
  assert.equal(model.attendeeName, ticketFixture.attendeeName);
  assert.equal(model.eventTitle, ticketFixture.eventTitle);
  assert.match(model.schedule, /Pakistan time/);
  assert.match(model.schedule, /10:00/);
  assert.match(model.schedule, /5:00/);
  const expected = QRCode.create(ticketFixture.qrValue, {
    errorCorrectionLevel: 'M',
  }).modules;
  const actual = Array.from({ length: model.qr.size }, () =>
    Array(model.qr.size).fill(false),
  );
  for (const { x, y, width } of model.qr.runs)
    for (let i = x; i < x + width; i++) actual[y][i] = true;
  for (let y = 0; y < model.qr.size; y++) {
    for (let x = 0; x < model.qr.size; x++) {
      const quiet =
        x < 4 || y < 4 || x >= model.qr.size - 4 || y >= model.qr.size - 4;
      assert.equal(
        actual[y][x],
        quiet ? false : Boolean(expected.get(y - 4, x - 4)),
      );
    }
  }
  assert.match(ticketQrSvg(model.qr), /fill="#000"/);
  assert.match(ticketQrSvg(model.qr), /fill="#fff"/);
  assert.equal(TICKET_DOCUMENT_FILENAME, 'eventora-ticket.pdf');
  assert.equal(
    JSON.stringify(model).includes(ticketFixture.qrValue),
    false,
    'raw credential is not retained after encoding',
  );
});

test('checked-in, voided, and missing-credential tickets cannot produce documents', () => {
  for (const status of ['CHECKED_IN', 'VOIDED']) {
    assert.throws(
      () => createTicketDocument({ ...ticketFixture, status }),
      /Only issued tickets/,
    );
  }
  assert.throws(
    () => createTicketDocument({ ...ticketFixture, qrValue: null }),
    /Only issued tickets/,
  );
});

test('every export awaits owner refresh and uses the refreshed data instead of the displayed snapshot', async () => {
  const order = [];
  const model = await refreshTicketDocument(
    ticketFixture.id,
    async (id) => {
      assert.equal(id, ticketFixture.id);
      order.push('refresh');
      return { ...ticketFixture, venue: 'Latest venue' };
    },
    (ticket) => {
      order.push('cache');
      assert.equal(ticket.venue, 'Latest venue');
    },
  );
  assert.deepEqual(order, ['refresh', 'cache']);
  assert.equal(model.venue, 'Latest venue');
});

test('refresh failure, ownership mismatch, or newly changed status stops export', async () => {
  let cached = false;
  await assert.rejects(
    refreshTicketDocument(
      ticketFixture.id,
      async () => {
        throw new Error('offline');
      },
      () => {
        cached = true;
      },
    ),
    /offline/,
  );
  assert.equal(cached, false);
  await assert.rejects(
    refreshTicketDocument(
      ticketFixture.id,
      async () => ({ ...ticketFixture, id: 'other-ticket' }),
      () => {
        cached = true;
      },
    ),
    /Unable to verify/,
  );
  assert.equal(cached, false);
  await assert.rejects(
    refreshTicketDocument(
      ticketFixture.id,
      async () => ({ ...ticketFixture, status: 'CHECKED_IN', qrValue: null }),
      (ticket) => {
        cached = ticket.status === 'CHECKED_IN';
      },
    ),
    /Only issued tickets/,
  );
  assert.equal(
    cached,
    true,
    'latest status still updates the existing ticket display',
  );
});

test('print document escapes data, retains long content, and excludes app controls and raw credentials', () => {
  const attendeeName =
    '<script>alert("ticket")</script> & ' + 'Long name '.repeat(10);
  const model = createTicketDocument({ ...ticketFixture, attendeeName });
  const html = createTicketPrintHtml(model);
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('Long name '.repeat(10)));
  assert.ok(html.includes(ticketFixture.id));
  assert.ok(!html.includes(ticketFixture.qrValue));
  assert.match(html, /@page\{size:A4;margin:15mm\}/);
  assert.match(html, /width:52mm;height:52mm/);
  assert.match(
    html,
    /nav,button,\[data-print-hidden\]\{display:none!important\}/,
  );
});

const fonts = async () => ({
  body: (
    await readFile(
      new URL(
        '../src/features/tickets/assets/DMSans-Regular.ttf',
        import.meta.url,
      ),
    )
  ).toString('base64'),
  heading: (
    await readFile(
      new URL(
        '../src/features/tickets/assets/SpaceGrotesk-SemiBold.ttf',
        import.meta.url,
      ),
    )
  ).toString('base64'),
});

test('real PDF generation produces a downloadable PDF with embedded text and fonts', async () => {
  const blob = await createTicketPdf(
    createTicketDocument({
      ...ticketFixture,
      attendeeName: 'Élodie ' + 'LongName'.repeat(12),
    }),
    await fonts(),
  );
  assert.equal(blob.type, 'application/pdf');
  const bytes = Buffer.from(await blob.arrayBuffer());
  assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
  assert.ok(bytes.toString('latin1').includes('/FontFile2'));
  assert.ok(bytes.toString('latin1').includes('/ToUnicode'));
  assert.ok(!bytes.toString('latin1').includes(ticketFixture.qrValue));
});

test('PDF generation reports unsupported glyphs instead of silently corrupting ticket text', async () => {
  await assert.rejects(
    createTicketPdf(
      createTicketDocument({ ...ticketFixture, attendeeName: 'Test 😀' }),
      await fonts(),
    ),
    /Print Ticket instead/,
  );
});

test('print waits for fonts, cleans its isolated frame after the dialog, and cancels on navigation', async () => {
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
  };
  class Element {
    isConnected = true;
    focusCount = 0;
    focus() {
      this.focusCount++;
    }
  }
  const originalFocus = new Element();
  const timers = new Set();
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  let frame;
  let finishFonts;
  let printCalls = 0;
  const model = createTicketDocument(ticketFixture);
  try {
    globalThis.HTMLElement = Element;
    globalThis.window = {
      setTimeout: () => {
        const id = {};
        timers.add(id);
        return id;
      },
      clearTimeout: (id) => timers.delete(id),
    };
    globalThis.document = {
      activeElement: originalFocus,
      body: {
        append: (node) => {
          node.isConnected = true;
        },
      },
      createElement: (tag) => {
        assert.equal(tag, 'iframe');
        const handlers = {};
        frame = {
          style: {},
          isConnected: false,
          setAttribute() {},
          addEventListener: (name, callback) => {
            handlers[name] = callback;
          },
          contentWindow: {
            focus() {},
            print() {
              printCalls++;
            },
            addEventListener: (name, callback) => {
              handlers[name] = callback;
            },
          },
          contentDocument: {
            fonts: {
              ready: new Promise((resolve) => {
                finishFonts = resolve;
              }),
            },
          },
          remove() {
            this.isConnected = false;
          },
          emit: (name) => handlers[name](),
        };
        return frame;
      },
    };
    const printed = printTicketDocument(model);
    frame.emit('load');
    await tick();
    assert.equal(printCalls, 0);
    finishFonts();
    await tick();
    assert.equal(printCalls, 1);
    frame.emit('afterprint');
    await printed;
    assert.equal(frame.isConnected, false);
    assert.equal(timers.size, 0);
    assert.equal(originalFocus.focusCount, 1);

    const controller = new AbortController();
    const cancelled = printTicketDocument(model, controller.signal);
    const rejection = assert.rejects(cancelled, { name: 'AbortError' });
    frame.emit('load');
    controller.abort();
    finishFonts();
    await rejection;
    await tick();
    assert.equal(
      printCalls,
      1,
      'an abandoned ticket page must not open another print dialog',
    );
    assert.equal(frame.isConnected, false);
    assert.equal(timers.size, 0);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
});
