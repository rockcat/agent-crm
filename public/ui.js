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

document.querySelectorAll('[data-close]').forEach((button) => {
  button.addEventListener('click', () => document.getElementById(button.dataset.close).close());
});
