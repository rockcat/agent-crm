export const $ = (selector) => document.querySelector(selector);
const notice = $('#notice');

export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function showNotice(message, isError = false) {
  notice.textContent = message;
  notice.classList.toggle('error', isError);
  notice.hidden = false;
}

export async function request(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: options.body ? { 'Content-Type': 'application/json' } : {},
  });
  if (!response.ok) {
    const type = response.headers.get('content-type') || '';
    const body = type.includes('application/json') ? await response.json() : null;
    throw new Error(body?.error || `Request failed (${response.status}).`);
  }
  return response.json();
}

export function initials(name) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
}

export function badge(value) {
  return element('span', `badge ${value || ''}`, value || 'Unknown');
}

export function emptyMessage(text) {
  return element('p', 'empty-list', text);
}

export function countOf(count, singular, plural) {
  return `${count} ${count === 1 ? singular : plural}`;
}

export const contactCount = (count) => countOf(count, 'contact', 'contacts');

/** A clickable row with an avatar; selected is left out for rows that open another view. */
export function listRow({ title, subtitle, extra, trailing, selected, onClick }) {
  const row = element('button', `contact-row${selected ? ' selected' : ''}`);
  row.type = 'button';
  if (selected !== undefined) row.setAttribute('aria-pressed', String(selected));
  const main = element('span', 'contact-main');
  main.append(element('strong', '', title), element('span', '', subtitle));
  if (extra) main.append(element('span', 'contact-activity', extra));
  row.append(element('span', 'avatar', initials(title)), main, trailing);
  row.addEventListener('click', onClick);
  return row;
}

/** A labelled detail; value may be text or a node. */
export function infoItem(label, value) {
  const item = element('div');
  item.append(element('span', 'info-label', label), value instanceof Node ? value : element('span', 'info-value', value || 'Not added'));
  return item;
}

export function websiteLink(website) {
  if (!website) return null;
  const link = element('a', 'info-value', website.replace(/^https?:\/\//i, ''));
  link.href = website;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

export function openDialog(dialog, form) {
  form.reset();
  form.querySelector('.form-error').hidden = true;
  dialog.showModal();
}

export function formValues(form) {
  return Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
}

export async function submitForm(form, operation) {
  const button = form.querySelector('[type=submit]');
  const errorNode = form.querySelector('.form-error');
  errorNode.hidden = true;
  button.disabled = true;
  try {
    await operation();
  } catch (error) {
    errorNode.textContent = error.message;
    errorNode.hidden = false;
  } finally {
    button.disabled = false;
  }
}

let confirmedOperation = null;

/** Asks before deleting; a failed operation keeps the dialog open and shows the error. */
export function confirmDelete({ title, text, operation }) {
  $('#delete-title').textContent = title;
  $('#delete-text').textContent = text;
  confirmedOperation = operation;
  openDialog($('#delete-dialog'), $('#delete-form'));
}

$('#delete-form').addEventListener('submit', (event) => {
  event.preventDefault();
  submitForm(event.currentTarget, async () => {
    await confirmedOperation();
    $('#delete-dialog').close();
  });
});

document.querySelectorAll('[data-close]').forEach((button) => {
  button.addEventListener('click', () => document.getElementById(button.dataset.close).close());
});
