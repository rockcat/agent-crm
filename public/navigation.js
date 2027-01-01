import { $, request } from './ui.js';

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

/** Updates the totals on the tabs. They are only a hint, so a failure leaves the old ones in place. */
export async function refreshCounts() {
  try {
    const counts = await request('api/counts');
    for (const node of document.querySelectorAll('[data-count]')) {
      node.textContent = counts[node.dataset.count].toLocaleString();
    }
  } catch {
    // The list request that runs alongside reports any connection problem.
  }
}

export const openContact = (id) => openView('contacts', id);
export const openCompany = (id) => openView('companies', id);
export const openCampaign = (id) => openView('campaigns', id);

for (const tab of document.querySelectorAll('[data-view]')) {
  tab.addEventListener('click', () => openView(tab.dataset.view));
}
