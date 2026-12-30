import { $, contactCount, element, formValues, request, submitForm } from './ui.js';

const COLORS = ['gray', 'green', 'amber', 'red', 'blue', 'purple'];
const dialog = $('#status-dialog');
const rows = $('#status-rows');
const form = $('#status-form');
const errorNode = $('#status-error');
let statuses = [];
let onChange = () => {};

const label = (name) => name[0].toUpperCase() + name.slice(1);

function optionFor(value, text) {
  const option = element('option', '', text);
  option.value = value;
  return option;
}

/** Lists the options again, keeping the current choice if it still exists. */
function fillStatusSelect(select, emptyLabel) {
  const { value } = select;
  select.replaceChildren(optionFor('', emptyLabel), ...statuses.map(({ name }) => optionFor(name, label(name))));
  select.value = statuses.some(({ name }) => name === value) ? value : '';
}

export async function loadStatuses() {
  statuses = await request('api/statuses');
  fillStatusSelect($('#contact-status'), 'All statuses');
  // An open form keeps its options, so that a choice in progress is not lost.
  if (!$('#contact-dialog').open) fillStatusSelect($('#contact-form').elements.status, 'Default');
}

export function defaultStatusName() {
  return statuses[0]?.name ?? '';
}

export function statusBadge(name) {
  const color = statuses.find((status) => status.name === name)?.color ?? 'gray';
  return element('span', `badge status-badge tone-${color}`, name ? label(name) : 'Unknown');
}

export function onStatusesChanged(callback) {
  onChange = callback;
}

function showError(message) {
  errorNode.textContent = message;
  errorNode.hidden = !message;
}

async function change(operation, { redraw = true } = {}) {
  showError('');
  try {
    await operation();
    await loadStatuses();
    if (redraw) renderRows();
    onChange();
  } catch (error) {
    showError(error.message);
    renderRows();
  }
}

function patchStatus(status, changes) {
  // Rows stay in place here: redrawing would swallow a click that caused this edit to be saved.
  return change(() => request(`api/statuses/${status.id}`, { method: 'PATCH', body: JSON.stringify(changes) }), { redraw: false });
}

function button(text, title, onClick, disabled = false) {
  const node = element('button', 'icon-button', text);
  node.type = 'button';
  node.title = title;
  node.setAttribute('aria-label', title);
  node.disabled = disabled;
  node.addEventListener('click', onClick);
  return node;
}

function move(index, offset) {
  const ids = statuses.map(({ id }) => id);
  [ids[index], ids[index + offset]] = [ids[index + offset], ids[index]];
  return change(() => request('api/statuses/order', { method: 'PUT', body: JSON.stringify({ ids }) }));
}

function remove(id, replacementId) {
  const query = replacementId ? `?${new URLSearchParams({ replacement_id: replacementId })}` : '';
  return change(() => request(`api/statuses/${id}${query}`, { method: 'DELETE' }));
}

function askForReplacement(row, id) {
  const current = statuses.find((status) => status.id === id);
  const select = element('select');
  select.setAttribute('aria-label', 'Replacement status');
  select.append(...statuses.filter((status) => status.id !== id).map((status) => optionFor(status.id, label(status.name))));
  const confirm = element('button', 'button primary small', 'Move and delete');
  confirm.type = 'button';
  confirm.addEventListener('click', () => remove(id, select.value));
  const cancel = element('button', 'button secondary small', 'Cancel');
  cancel.type = 'button';
  cancel.addEventListener('click', renderRows);
  const text = element('p', 'form-hint', `Delete "${label(current.name)}" and move ${contactCount(current.contact_count)} to:`);
  const actions = element('div', 'status-replace');
  actions.append(select, confirm, cancel);
  row.replaceChildren(text, actions);
  row.classList.add('replacing');
  select.focus();
}

function statusRow(status, index) {
  const row = element('div', 'status-row');
  const name = element('input');
  name.value = status.name;
  name.maxLength = 50;
  name.setAttribute('aria-label', `Name of ${status.name}`);
  name.addEventListener('change', () => patchStatus(status, { name: name.value }));
  const color = colorSelect(status.color);
  color.setAttribute('aria-label', `Colour of ${status.name}`);
  color.addEventListener('change', () => patchStatus(status, { color: color.value }));
  row.append(
    button('↑', `Move ${status.name} up`, () => move(index, -1), index === 0),
    button('↓', `Move ${status.name} down`, () => move(index, 1), index === statuses.length - 1),
    name,
    color,
    element('span', 'status-usage', contactCount(status.contact_count)),
    button('×', `Delete ${status.name}`, () => {
      const inUse = statuses.find(({ id }) => id === status.id)?.contact_count;
      return inUse ? askForReplacement(row, status.id) : remove(status.id);
    }, statuses.length === 1),
  );
  return row;
}

function colorSelect(value) {
  const select = element('select', `tone-${value}`);
  select.append(...COLORS.map((color) => optionFor(color, label(color))));
  select.value = value;
  select.addEventListener('change', () => { select.className = `tone-${select.value}`; });
  return select;
}

function renderRows() {
  rows.replaceChildren(...statuses.map(statusRow));
}

$('#manage-statuses').addEventListener('click', async () => {
  form.reset();
  form.querySelector('.form-error').hidden = true;
  showError('');
  dialog.showModal();
  try {
    await loadStatuses();
  } catch (error) {
    showError(error.message);
  }
  renderRows();
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  submitForm(form, async () => {
    await request('api/statuses', { method: 'POST', body: JSON.stringify(formValues(form)) });
    form.reset();
    await loadStatuses();
    renderRows();
    onChange();
  });
});

form.elements.color.append(...COLORS.map((color) => optionFor(color, label(color))));
