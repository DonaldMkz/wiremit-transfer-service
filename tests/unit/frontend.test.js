// @vitest-environment jsdom
import { readFileSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const html = readFileSync('public/index.html', 'utf8');
const element = (id) => document.getElementById(id);
const response = (body, status = 200) => ({ ok: status < 400, json: async () => body });
let customers;
let transfers;
let fetchMock;
let directoryError;
let creationError;
let cancellationError;

const createdTransfer = {
  id: '103',
  customerId: '1',
  recipientId: '11',
  amount: '100.50',
  fee: '3.02',
  total: '103.52',
  status: 'PENDING',
  createdAt: '2026-12-08T12:00:00.000Z',
};

async function handleRequest(path, options = {}) {
  if (path === '/health') return response({ status: 'ok' });
  if (path === '/customers')
    return directoryError ? response({ error: directoryError }, 500) : response(customers);
  if (path === '/transfers' && options.method === 'POST') {
    if (creationError) return response({ error: creationError }, 400);
    transfers = [{ ...createdTransfer }, ...transfers];
    return response(createdTransfer, 201);
  }
  const url = new window.URL(path, 'http://localhost');
  if (url.pathname.startsWith('/customers/')) {
    const customerId = url.pathname.split('/')[2];
    const status = url.searchParams.get('status');
    return response(
      transfers.filter(
        (transfer) => transfer.customerId === customerId && (!status || transfer.status === status),
      ),
    );
  }
  const id = path.split('/')[2];
  const transfer = transfers.find((item) => item.id === id);
  if (options.method === 'PATCH') {
    if (cancellationError) return response({ error: cancellationError }, 409);
    transfer.status = 'CANCELLED';
  }
  return transfer ? response({ ...transfer }) : response({ error: 'Transfer not found.' }, 404);
}

async function start({ showHistory = true } = {}) {
  await import('../../public/app.js');
  await vi.waitFor(() => {
    expect(element('customer-select').disabled).toBe(false);
  });
  if (showHistory) element('view-history-button').click();
  await vi.waitFor(() => {
    expect(element('history-table').getAttribute('aria-busy')).toBe('false');
  });
}

function select(id, value) {
  element(id).value = value;
  element(id).dispatchEvent(new window.Event('change', { bubbles: true }));
}

function submit() {
  element('recipient-select').value = '11';
  element('amount').value = '100.50';
  element('transfer-form').dispatchEvent(
    new window.Event('submit', { bubbles: true, cancelable: true }),
  );
}

describe('Browser transfer workspace', () => {
  beforeEach(() => {
    vi.resetModules();
    const parsed = new window.DOMParser().parseFromString(html, 'text/html');
    document.body.innerHTML = parsed.body.innerHTML;
    // jsdom does not render native dialogs; emulate their open/close state for interaction tests.
    window.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    window.HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    customers = [
      {
        id: '1',
        fullName: 'Amina Ndlovu',
        recipients: [
          { id: '11', fullName: 'Tariro Moyo' },
          { id: '12', fullName: 'Kelvin Banda' },
        ],
      },
      { id: '2', fullName: 'Chipo Dube', recipients: [{ id: '21', fullName: 'Noah Sibanda' }] },
    ];
    transfers = [
      { ...createdTransfer, id: '101' },
      { ...createdTransfer, id: '102', recipientId: '12', status: 'PAID' },
    ];
    directoryError = '';
    creationError = '';
    cancellationError = '';
    fetchMock = vi.fn(handleRequest);
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps history hidden and does not request transfers until the button is clicked', async () => {
    await start({ showHistory: false });
    expect(element('history-content').hidden).toBe(true);
    expect(element('refresh-button').hidden).toBe(true);
    expect(element('view-history-button').textContent.trim()).toBe('View transfer history');
    expect(element('view-history-button').getAttribute('aria-expanded')).toBe('false');
    expect(fetchMock.mock.calls.some(([path]) => path.includes('/transfers'))).toBe(false);
    element('view-history-button').click();
    await vi.waitFor(() => expect(element('transfer-count').textContent).toBe('2 transfers'));
    expect(element('history-content').hidden).toBe(false);
    expect(element('view-history-button').getAttribute('aria-expanded')).toBe('true');
  });

  it('loads real directory names, requested history and service status', async () => {
    await start();
    expect(element('customer-select').textContent).toContain('Amina Ndlovu');
    expect(element('recipient-select').textContent).toContain('Tariro Moyo');
    expect(element('history-body').textContent).toContain('Kelvin Banda');
    expect(element('history-body').textContent).toContain('$103.52');
    expect(element('service-status').textContent).toBe('Service available');
  });

  it('switches customer recipients and clears the previous customer history', async () => {
    await start();
    select('customer-select', '2');
    expect(element('history-content').hidden).toBe(true);
    expect(element('history-body').textContent).not.toContain('Transfer #101');
    expect(fetchMock.mock.calls.some(([path]) => path === '/customers/2/transfers')).toBe(false);
    element('view-history-button').click();
    await vi.waitFor(() =>
      expect(element('history-body').textContent).toContain('No transfers yet'),
    );
    expect(element('recipient-select').textContent).toContain('Noah Sibanda');
    expect(element('recipient-select').textContent).not.toContain('Tariro Moyo');
    expect(element('history-body').textContent).not.toContain('Transfer #101');
  });

  it('hides history and reloads fresh records when opened again', async () => {
    await start();
    element('view-history-button').click();
    expect(element('history-content').hidden).toBe(true);
    expect(element('history-body').children).toHaveLength(0);
    transfers = [];
    element('view-history-button').click();
    await vi.waitFor(() =>
      expect(element('history-body').textContent).toContain('No transfers yet'),
    );
    expect(fetchMock.mock.calls.filter(([path]) => path === '/customers/1/transfers')).toHaveLength(
      2,
    );
  });

  it('does not reopen or load hidden history after a transfer is created', async () => {
    await start({ showHistory: false });
    submit();
    await vi.waitFor(() => expect(element('create-button').disabled).toBe(false));
    expect(element('details-dialog').open).toBe(true);
    expect(element('history-content').hidden).toBe(true);
    expect(fetchMock.mock.calls.some(([path]) => path === '/customers/1/transfers')).toBe(false);
  });

  it('disables creation for a customer without saved recipients', async () => {
    customers[1].recipients = [];
    await start();
    select('customer-select', '2');
    expect(element('create-button').disabled).toBe(true);
    expect(element('recipient-select').disabled).toBe(true);
    expect(element('recipient-hint').textContent).toBe('This customer has no saved recipients.');
    await vi.waitFor(() =>
      expect(element('history-table').getAttribute('aria-busy')).toBe('false'),
    );
  });

  it('filters history and only offers cancellation for pending records', async () => {
    await start();
    expect(document.querySelectorAll('.cancel-button')).toHaveLength(1);
    select('status-filter', 'PAID');
    await vi.waitFor(() => expect(element('transfer-count').textContent).toBe('1 transfer'));
    expect(element('history-body').textContent).toContain('Paid');
    expect(document.querySelectorAll('.cancel-button')).toHaveLength(0);
  });

  it('sends amount strings to the API and displays the returned receipt', async () => {
    await start();
    submit();
    await vi.waitFor(() => expect(element('details-dialog').open).toBe(true));
    const call = fetchMock.mock.calls.find(
      ([path, options]) => path === '/transfers' && options.method === 'POST',
    );
    expect(JSON.parse(call[1].body)).toEqual({
      customerId: '1',
      recipientId: '11',
      amount: '100.50',
    });
    expect(element('details-fee').textContent).toBe('$3.02');
    expect(element('details-total').textContent).toBe('$103.52');
    expect(element('details-title').textContent).toBe('Transfer #103');
    await vi.waitFor(() => expect(element('create-button').disabled).toBe(false));
    expect(element('amount').value).toBe('');
  });

  it('prevents a second submission while creation is in progress', async () => {
    await start();
    let resolveCreation;
    const pending = new Promise((resolve) => {
      resolveCreation = resolve;
    });
    fetchMock.mockImplementationOnce(() => pending);
    submit();
    submit();
    expect(
      fetchMock.mock.calls.filter(
        ([path, options]) => path === '/transfers' && options.method === 'POST',
      ),
    ).toHaveLength(1);
    expect(element('create-button').disabled).toBe(true);
    resolveCreation(response(createdTransfer, 201));
    await vi.waitFor(() => expect(element('create-button').disabled).toBe(false));
  });

  it('keeps entered values and shows API validation errors', async () => {
    creationError = 'Recipient does not exist or does not belong to this customer.';
    await start();
    submit();
    await vi.waitFor(() => expect(element('create-error').hidden).toBe(false));
    expect(element('create-error').textContent).toBe(creationError);
    expect(element('amount').value).toBe('100.50');
    expect(element('details-dialog').open).toBe(false);
  });

  it('retrieves the latest transfer details when a history record is opened', async () => {
    await start();
    document.querySelector('.recipient-button').click();
    await vi.waitFor(() => expect(element('details-dialog').open).toBe(true));
    expect(fetchMock.mock.calls.some(([path]) => path === '/transfers/101')).toBe(true);
    element('close-details').click();
    expect(element('details-dialog').open).toBe(false);
  });

  it('asks for confirmation and lets the user keep a transfer', async () => {
    await start();
    document.querySelector('.cancel-button').click();
    expect(element('cancel-dialog').open).toBe(true);
    expect(element('cancel-description').textContent).toContain('Tariro Moyo');
    element('keep-transfer').click();
    expect(element('cancel-dialog').open).toBe(false);
    expect(fetchMock.mock.calls.some(([, options]) => options.method === 'PATCH')).toBe(false);
  });

  it('cancels only after confirmation and refreshes history', async () => {
    await start();
    document.querySelector('.cancel-button').click();
    element('confirm-cancel').click();
    await vi.waitFor(() => expect(element('cancel-dialog').open).toBe(false));
    await vi.waitFor(() => expect(document.querySelectorAll('.cancel-button')).toHaveLength(0));
    expect(element('history-body').textContent).toContain('Cancelled');
    expect(element('feedback-text').textContent).toBe('Transfer #101 cancelled.');
  });

  it('shows cancellation conflicts without displaying false success', async () => {
    cancellationError = 'Only pending transfers can be cancelled.';
    await start();
    document.querySelector('.cancel-button').click();
    element('confirm-cancel').click();
    await vi.waitFor(() => expect(element('cancel-error').hidden).toBe(false));
    expect(element('cancel-error').textContent).toBe(cancellationError);
    expect(element('cancel-dialog').open).toBe(true);
    expect(element('confirm-cancel').disabled).toBe(false);
  });

  it('renders customer and recipient names as text rather than HTML', async () => {
    customers[0].fullName = '<img src=x onerror=alert(1)>';
    customers[0].recipients[0].fullName = '<script>alert(1)</script>';
    await start();
    expect(element('history-body').textContent).toContain('<script>alert(1)</script>');
    expect(element('history-body').querySelector('script')).toBeNull();
    expect(element('customer-select').querySelector('img')).toBeNull();
  });

  it('recovers from an unavailable customer directory when refreshed', async () => {
    directoryError = 'Internal server error.';
    await import('../../public/app.js');
    await vi.waitFor(() => expect(element('feedback').hidden).toBe(false));
    expect(element('history-body').textContent).toContain('Could not load your workspace');
    directoryError = '';
    element('view-history-button').click();
    await vi.waitFor(() => expect(element('customer-select').disabled).toBe(false));
    await vi.waitFor(() => expect(element('transfer-count').textContent).toBe('2 transfers'));
  });

  it('shows a useful network error and reloads history when refreshed', async () => {
    fetchMock.mockImplementation((path, options) =>
      path === '/customers/1/transfers'
        ? Promise.reject(new TypeError('Network failure'))
        : handleRequest(path, options),
    );
    await start();
    expect(element('history-body').textContent).toContain('Could not load transfers');
    expect(element('feedback-text').textContent).toContain('Could not reach the service');
    fetchMock.mockImplementation(handleRequest);
    element('refresh-button').click();
    await vi.waitFor(() => expect(element('transfer-count').textContent).toBe('2 transfers'));
  });

  it('ignores a slower response for an older filter selection', async () => {
    await start();
    let resolveOld;
    const oldResponse = new Promise((resolve) => {
      resolveOld = resolve;
    });
    fetchMock.mockImplementationOnce(() => oldResponse);
    select('status-filter', 'PENDING');
    select('status-filter', 'PAID');
    await vi.waitFor(() => expect(element('history-body').textContent).toContain('Paid'));
    resolveOld(response([transfers[0]]));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(element('history-body').textContent).toContain('Paid');
    expect(element('history-body').textContent).not.toContain('Pending');
  });

  it('ignores an in-flight history response after history is hidden', async () => {
    await start({ showHistory: false });
    let resolveHistory;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveHistory = resolve;
        }),
    );
    element('view-history-button').click();
    expect(element('history-table').getAttribute('aria-busy')).toBe('true');
    element('view-history-button').click();
    resolveHistory(response(transfers));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(element('history-content').hidden).toBe(true);
    expect(element('history-body').children).toHaveLength(0);
    expect(element('history-table').getAttribute('aria-busy')).toBe('false');
  });
});
