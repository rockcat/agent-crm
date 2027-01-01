import { $, request } from './ui.js';

const views = new Map();
let activeView = null;

/**
 * Views register themselves here, so that they can open each other without importing each other.
 * A view has show(id), where null means nothing is selected, and selectedId().
 */
export function registerView(name, view) {
  views.set(name, view);
}

// The slash keeps addresses from matching element IDs, which the browser would scroll to.
const routeHash = (name, id) => `#/${name}${id ? `/${id}` : ''}`;

/** Puts the selection of the visible view in the address bar; an unchanged address adds no history. */
export function recordRoute(name, id, { replace = false } = {}) {
  const hash = routeHash(name, id);
  if (name !== activeView || hash === location.hash) return;
  if (replace) history.replaceState(null, '', hash);
  else history.pushState(null, '', hash);
}

function display(name) {
  activeView = name;
  for (const view of views.keys()) {
    $(`#${view}-view`).hidden = view !== name;
    const tab = $(`[data-view=${view}]`);
    if (view === name) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  $('#notice').hidden = true;
}

/** Opens a view, by default with whatever was last selected in it. */
function openView(name, id = views.get(name).selectedId()) {
  display(name);
  recordRoute(name, id);
  return views.get(name).show(id);
}

/** Shows what the address bar says, for page loads and the back and forward buttons. */
export function openCurrentRoute() {
  const [, name, id] = /^#\/([a-z]+)(?:\/(\d+))?$/.exec(location.hash) ?? [];
  const known = views.has(name);
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  display(known ? name : 'contacts');
  if (!known) recordRoute('contacts', null, { replace: true });
  return views.get(activeView).show(known && id ? Number(id) : null);
}

window.addEventListener('popstate', openCurrentRoute);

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
