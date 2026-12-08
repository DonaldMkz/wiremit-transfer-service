const element = (id) => document.getElementById(id);
const customerSelect = element('customer-select');
const recipientSelect = element('recipient-select');
const statusFilter = element('status-filter');
const form = element('transfer-form');
const createButton = element('create-button');
const viewHistoryButton = element('view-history-button');
const detailsDialog = element('details-dialog');
const cancelDialog = element('cancel-dialog');
const statusLabels = { PENDING: 'Pending', PAID: 'Paid', FAILED: 'Failed', CANCELLED: 'Cancelled' };
const moneyFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const dateFormat = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const fullDateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});
const state = {
  customers: [],
  customerId: '',
  historyRequest: 0,
  historyVisible: false,
  creating: false,
  cancelling: null,
};

async function api(path, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(path, {
      ...options,
      headers: {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      signal: controller.signal,
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || 'The request could not be completed.');
    return body;
  } catch (error) {
    if (error.name === 'AbortError')
      throw new Error('The request took too long. Please try again.', { cause: error });
    if (error instanceof TypeError)
      throw new Error('Could not reach the service. Check your connection and try again.', {
        cause: error,
      });
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

// Number conversion is only for display. The API calculates every fee and total.
const money = (value) => moneyFormat.format(Number(value));
const initials = (name) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
const selectedCustomer = () => state.customers.find((customer) => customer.id === state.customerId);
const recipientName = (id, customerId = state.customerId) =>
  state.customers
    .find((customer) => customer.id === customerId)
    ?.recipients.find((recipient) => recipient.id === id)?.fullName || `Recipient #${id}`;

function option(value, label) {
  const node = document.createElement('option');
  node.value = value;
  node.textContent = label;
  return node;
}

function feedback(message, isError = false) {
  element('feedback-text').textContent = message;
  element('feedback').classList.toggle('error', isError);
  element('feedback').setAttribute('role', isError ? 'alert' : 'status');
  element('feedback').hidden = false;
}

function setBadge(node, status) {
  node.textContent = statusLabels[status] || status;
  node.className = `badge badge-${status.toLowerCase()}`;
}

function updateForm() {
  const customer = selectedCustomer();
  createButton.disabled = state.creating || !customer?.recipients.length;
  customerSelect.disabled = state.creating || !state.customers.length;
  recipientSelect.disabled = state.creating || !customer?.recipients.length;
  element('amount').disabled = state.creating || !customer?.recipients.length;
  createButton.textContent = state.creating ? 'Creating transfer…' : 'Create transfer';
}

function updateCustomer() {
  const customer = selectedCustomer();
  recipientSelect.replaceChildren(option('', 'Choose a recipient'));
  for (const recipient of customer?.recipients || [])
    recipientSelect.append(option(recipient.id, recipient.fullName));
  element('customer-avatar').textContent = customer ? initials(customer.fullName) : 'W';
  element('recipient-hint').textContent = customer?.recipients.length
    ? 'Choose from this customer’s saved recipients.'
    : 'This customer has no saved recipients.';
  element('create-error').hidden = true;
  updateForm();
}

function emptyHistory(title, description = '') {
  const row = document.createElement('tr');
  const cell = document.createElement('td');
  const heading = document.createElement('strong');
  const text = document.createElement('span');
  heading.textContent = title;
  text.textContent = description;
  cell.colSpan = 6;
  cell.className = 'empty-cell';
  cell.append(heading, text);
  row.append(cell);
  element('history-body').replaceChildren(row);
}

function showDetails(transfer) {
  element('details-title').textContent = `Transfer #${transfer.id}`;
  const name = recipientName(transfer.recipientId, transfer.customerId);
  element('details-recipient').textContent = name;
  element('details-avatar').textContent = initials(name);
  setBadge(element('details-status'), transfer.status);
  element('details-amount').textContent = money(transfer.amount);
  element('details-fee').textContent = money(transfer.fee);
  element('details-total').textContent = money(transfer.total);
  element('details-date').textContent = fullDateFormat.format(new Date(transfer.createdAt));
  if (!detailsDialog.open) detailsDialog.showModal();
}

async function openDetails(transfer, button) {
  button.disabled = true;
  try {
    showDetails(await api(`/transfers/${encodeURIComponent(transfer.id)}`));
  } catch (error) {
    feedback(error.message, true);
  } finally {
    button.disabled = false;
  }
}

function askCancellation(transfer) {
  state.cancelling = transfer;
  element('cancel-description').textContent =
    `Transfer #${transfer.id} for ${money(transfer.amount)} to ${recipientName(transfer.recipientId)} will be marked as cancelled.`;
  element('cancel-error').hidden = true;
  cancelDialog.showModal();
}

function renderHistory(transfers) {
  element('transfer-count').textContent =
    `${transfers.length} ${transfers.length === 1 ? 'transfer' : 'transfers'}`;
  if (!transfers.length) {
    emptyHistory(
      statusFilter.value ? 'No matching transfers' : 'No transfers yet',
      statusFilter.value
        ? 'Try another status to see more activity.'
        : 'Create a transfer and it will appear here.',
    );
    return;
  }
  const rows = transfers.map((transfer) => {
    const row = element('transfer-row').content.firstElementChild.cloneNode(true);
    row.querySelector('.recipient-name').textContent = recipientName(transfer.recipientId);
    row.querySelector('.transfer-id').textContent = `Transfer #${transfer.id}`;
    const viewButton = row.querySelector('.recipient-button');
    viewButton.setAttribute(
      'aria-label',
      `View transfer ${transfer.id} to ${recipientName(transfer.recipientId)}`,
    );
    viewButton.addEventListener('click', () => {
      void openDetails(transfer, viewButton);
    });
    row.querySelector('.transfer-amount').textContent = money(transfer.amount);
    row.querySelector('.transfer-fee').textContent = `+ ${money(transfer.fee)} fee`;
    row.querySelector('.transfer-total').textContent = money(transfer.total);
    setBadge(row.querySelector('.transfer-status'), transfer.status);
    const date = row.querySelector('.transfer-date');
    date.textContent = dateFormat.format(new Date(transfer.createdAt));
    date.dateTime = transfer.createdAt;
    date.title = fullDateFormat.format(new Date(transfer.createdAt));
    const action = row.querySelector('.row-action');
    if (transfer.status === 'PENDING') {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'cancel-button';
      button.textContent = 'Cancel';
      button.setAttribute('aria-label', `Cancel transfer ${transfer.id}`);
      button.addEventListener('click', () => askCancellation(transfer));
      action.append(button);
    } else {
      action.textContent = '—';
      action.className = 'row-action no-action';
    }
    return row;
  });
  element('history-body').replaceChildren(...rows);
}

function setHistoryVisible(visible) {
  state.historyVisible = visible;
  element('history-content').hidden = !visible;
  element('refresh-button').hidden = !visible;
  viewHistoryButton.setAttribute('aria-expanded', String(visible));
  viewHistoryButton.textContent = visible ? 'Hide transfer history' : 'View transfer history';
  if (!visible) {
    // Ignore any response still on its way after history is closed or the customer changes.
    state.historyRequest++;
    element('history-body').replaceChildren();
    element('transfer-count').textContent = '';
    element('history-table').setAttribute('aria-busy', 'false');
  }
}

async function loadHistory() {
  if (!state.historyVisible) return;
  const request = ++state.historyRequest;
  if (!state.customerId) {
    emptyHistory('Choose a customer', 'Select a customer to see their transfers.');
    element('transfer-count').textContent = 'No customer selected';
    element('history-table').setAttribute('aria-busy', 'false');
    return;
  }
  element('history-table').setAttribute('aria-busy', 'true');
  element('transfer-count').textContent = 'Loading transfers…';
  emptyHistory('Loading transfers…');
  const status = statusFilter.value ? `?status=${encodeURIComponent(statusFilter.value)}` : '';
  try {
    const transfers = await api(
      `/customers/${encodeURIComponent(state.customerId)}/transfers${status}`,
    );
    // A slower previous request must not replace a newer customer or filter selection.
    if (request === state.historyRequest) renderHistory(transfers);
  } catch (error) {
    if (request !== state.historyRequest) return;
    emptyHistory('Could not load transfers', 'Select Refresh to try again.');
    element('transfer-count').textContent = 'History unavailable';
    feedback(error.message, true);
  } finally {
    if (request === state.historyRequest)
      element('history-table').setAttribute('aria-busy', 'false');
  }
}

async function checkHealth() {
  const badge = element('service-status');
  try {
    await api('/health');
    badge.textContent = 'Service available';
    badge.className = 'service-status online';
  } catch {
    badge.textContent = 'Service unavailable';
    badge.className = 'service-status offline';
  }
}

async function initialize() {
  void checkHealth();
  try {
    state.customers = await api('/customers');
    customerSelect.replaceChildren(
      ...state.customers.map((customer) => option(customer.id, customer.fullName)),
    );
    state.customerId = state.customers[0]?.id || '';
    if (!state.customers.length) customerSelect.append(option('', 'No customers available'));
    customerSelect.value = state.customerId;
    updateCustomer();
    await loadHistory();
  } catch (error) {
    customerSelect.replaceChildren(option('', 'Customers unavailable'));
    emptyHistory('Could not load your workspace', 'Select Refresh to try again.');
    element('transfer-count').textContent = 'Workspace unavailable';
    element('history-table').setAttribute('aria-busy', 'false');
    feedback(error.message, true);
    updateForm();
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (state.creating || !form.reportValidity()) return;
  element('create-error').hidden = true;
  state.creating = true;
  updateForm();
  try {
    const transfer = await api('/transfers', {
      method: 'POST',
      body: JSON.stringify({
        customerId: state.customerId,
        recipientId: recipientSelect.value,
        amount: element('amount').value,
      }),
    });
    element('amount').value = '';
    feedback(`Transfer #${transfer.id} created. Total: ${money(transfer.total)} including fees.`);
    showDetails(transfer);
    await loadHistory();
  } catch (error) {
    element('create-error').textContent = error.message;
    element('create-error').hidden = false;
  } finally {
    state.creating = false;
    updateForm();
  }
});

element('confirm-cancel').addEventListener('click', async () => {
  if (!state.cancelling || element('confirm-cancel').disabled) return;
  const transfer = state.cancelling;
  element('confirm-cancel').disabled = true;
  element('keep-transfer').disabled = true;
  element('confirm-cancel').textContent = 'Cancelling…';
  element('cancel-error').hidden = true;
  try {
    await api(`/transfers/${encodeURIComponent(transfer.id)}/cancel`, { method: 'PATCH' });
    cancelDialog.close();
    state.cancelling = null;
    feedback(`Transfer #${transfer.id} cancelled.`);
    await loadHistory();
  } catch (error) {
    element('cancel-error').textContent = error.message;
    element('cancel-error').hidden = false;
  } finally {
    element('confirm-cancel').disabled = false;
    element('keep-transfer').disabled = false;
    element('confirm-cancel').textContent = 'Cancel transfer';
  }
});

customerSelect.addEventListener('change', () => {
  state.customerId = customerSelect.value;
  element('feedback').hidden = true;
  setHistoryVisible(false);
  statusFilter.value = '';
  updateCustomer();
});
viewHistoryButton.addEventListener('click', async () => {
  setHistoryVisible(!state.historyVisible);
  if (!state.historyVisible) return;
  if (!state.customers.length) await initialize();
  else await loadHistory();
});
statusFilter.addEventListener('change', () => {
  void loadHistory();
});
element('refresh-button').addEventListener('click', async () => {
  element('refresh-button').disabled = true;
  element('feedback').hidden = true;
  try {
    if (!state.customers.length) await initialize();
    else await Promise.all([checkHealth(), loadHistory()]);
  } finally {
    element('refresh-button').disabled = false;
  }
});
element('dismiss-feedback').addEventListener('click', () => {
  element('feedback').hidden = true;
});
element('close-details').addEventListener('click', () => detailsDialog.close());
element('keep-transfer').addEventListener('click', () => cancelDialog.close());
cancelDialog.addEventListener('cancel', (event) => {
  if (element('confirm-cancel').disabled) event.preventDefault();
});

void initialize();
