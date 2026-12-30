import { $ } from './ui.js';

const views = new Map();

/** Views register themselves here, so that they can open each other without importing each other. */
export function registerView(name, show) {
  views.set(name, show);
}

export function openView(name, id) {
  for (const view of views.keys()) {
    $(`#${view}-view`).hidden = view !== name;
    const tab = $(`[data-view=${view}]`);
    if (view === name) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  $('#notice').hidden = true;
  return views.get(name)(id);
}

export const openContact = (id) => openView('contacts', id);
export const openCompany = (id) => openView('companies', id);

for (const tab of document.querySelectorAll('[data-view]')) {
  tab.addEventListener('click', () => openView(tab.dataset.view));
}
