import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canShareTicketFile,
  createTicketShareFile,
  isPreparedShareCurrent,
  isShareCancellation,
  PREPARED_SHARE_LIFETIME_MS,
  shareTicketFile,
  TICKET_SHARE_UNAVAILABLE,
} from '../src/features/tickets/ticket-share.ts';

const pdf = new Blob(['%PDF-1.4\nLocal test bytes only.'], {
  type: 'application/pdf',
});

test('sharing wraps the exact generated PDF bytes with a generic filename and PDF MIME type', async () => {
  const file = createTicketShareFile(pdf);
  assert.equal(file.name, 'eventora-ticket.pdf');
  assert.equal(file.type, 'application/pdf');
  assert.deepEqual(await file.arrayBuffer(), await pdf.arrayBuffer());
});

test('capability detection checks only files and uses the actual PDF file', () => {
  const file = createTicketShareFile(pdf);
  const api = {
    canShare(data) {
      assert.equal(this, api);
      assert.deepEqual(Object.keys(data), ['files']);
      assert.deepEqual(data.files, [file]);
      return true;
    },
    share() {
      throw new Error('Capability checks must not open a share sheet');
    },
  };
  assert.equal(canShareTicketFile(file, api), true);
});

test('missing, denied, or throwing file-sharing support provides fallback without sharing', () => {
  const file = createTicketShareFile(pdf);
  assert.equal(canShareTicketFile(file, {}), false);
  assert.equal(canShareTicketFile(file, { canShare: () => true }), false);
  assert.equal(
    canShareTicketFile(file, { share: () => Promise.resolve() }),
    false,
  );
  assert.equal(
    canShareTicketFile(file, {
      canShare: () => false,
      share: () => Promise.resolve(),
    }),
    false,
  );
  assert.equal(
    canShareTicketFile(file, {
      canShare: () => {
        throw new Error('blocked');
      },
      share: () => Promise.resolve(),
    }),
    false,
  );
});

test('native sharing is invoked synchronously before the caller loses user activation', async () => {
  const file = createTicketShareFile(pdf);
  let activation = true;
  let opened = false;
  let finishShare;
  const nativePromise = new Promise((resolve) => {
    finishShare = resolve;
  });
  const api = {
    canShare: () => true,
    share(data) {
      assert.equal(this, api);
      assert.equal(activation, true);
      assert.deepEqual(data, { files: [file], title: 'Eventora Ticket' });
      opened = true;
      return nativePromise;
    },
  };
  const pending = shareTicketFile(file, api);
  activation = false;
  assert.equal(
    opened,
    true,
    'no import, refresh, timer, or promise turn before the native call',
  );
  assert.equal(pending, nativePromise);
  finishShare();
  await pending;
});

test('capability is rechecked at the final click and an unsupported file never reaches share()', async () => {
  const file = createTicketShareFile(pdf);
  let supported = true;
  let shareCalls = 0;
  const api = {
    canShare: () => supported,
    share: () => {
      shareCalls++;
      return Promise.resolve();
    },
  };
  assert.equal(canShareTicketFile(file, api), true);
  supported = false;
  await assert.rejects(shareTicketFile(file, api), {
    message: TICKET_SHARE_UNAVAILABLE,
  });
  assert.equal(shareCalls, 0);
});

test('native cancellation is distinguished from errors without automatic retries or uploads', async () => {
  const error = new DOMException('Cancelled', 'AbortError');
  let calls = 0;
  const api = {
    canShare: () => true,
    share: () => {
      calls++;
      return Promise.reject(error);
    },
  };
  await assert.rejects(
    shareTicketFile(createTicketShareFile(pdf), api),
    (result) => result === error && isShareCancellation(result),
  );
  assert.equal(calls, 1);
  assert.equal(isShareCancellation({ name: 'AbortError' }), true);
  for (const other of [
    null,
    undefined,
    'AbortError',
    new Error('failure'),
    { name: 'DataError' },
  ])
    assert.equal(isShareCancellation(other), false);
});

test('synchronous permission errors and asynchronous delivery errors propagate to the UI once', async () => {
  const file = createTicketShareFile(pdf);
  const denied = new DOMException('Blocked', 'NotAllowedError');
  assert.throws(
    () =>
      shareTicketFile(file, {
        canShare: () => true,
        share() {
          throw denied;
        },
      }),
    (error) => error === denied,
  );
  const failed = new DOMException('Unavailable', 'DataError');
  await assert.rejects(
    shareTicketFile(file, {
      canShare: () => true,
      share: () => Promise.reject(failed),
    }),
    (error) => error === failed,
  );
});

test('prepared share files have a short client lifetime and cannot be reused after expiry or clock rollback', () => {
  const prepared = { file: createTicketShareFile(pdf), preparedAt: 100_000 };
  assert.equal(isPreparedShareCurrent(prepared, 100_000), true);
  assert.equal(
    isPreparedShareCurrent(prepared, 100_000 + PREPARED_SHARE_LIFETIME_MS - 1),
    true,
  );
  assert.equal(
    isPreparedShareCurrent(prepared, 100_000 + PREPARED_SHARE_LIFETIME_MS),
    false,
  );
  assert.equal(isPreparedShareCurrent(prepared, 99_999), false);
});
