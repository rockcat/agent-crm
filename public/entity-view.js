import { $, confirmDelete, countOf, emptyMessage, listRow, request, showNotice } from './ui.js';
import { recordRoute, refreshCounts } from './navigation.js';

const PAGE_SIZE = 50;

/**
 * A searchable list beside the details of the selected entity. The API must serve the list at
 * api/<plural>, and the details at api/<plural>/<id> with the entity itself under its singular name.
 * `elements` holds selectors for the list, count, detail, empty and search nodes.
 */
export function createEntityView({ singular, plural, hint, elements, filters = () => ({}), toRow, render, deleteText }) {
  const [list, count, detail, empty, search] = ['list', 'count', 'detail', 'empty', 'search'].map((key) => $(elements[key]));
  let selectedId = null;
  let current = null;
  let listVersion = 0;
  let detailVersion = 0;
  let searchTimer;

  async function load() {
    refreshCounts();
    const version = ++listVersion;
    try {
      const items = await request(`api/${plural}?${new URLSearchParams({ q: search.value.trim(), ...filters() })}`);
      if (version !== listVersion) return;
      count.textContent = `${countOf(items.length, singular, plural)}${items.length === PAGE_SIZE ? ` (first ${PAGE_SIZE})` : ''}`;
      const { scrollTop } = list;
      list.replaceChildren(...items.map((item) => listRow({
        ...toRow(item), selected: item.id === selectedId, onClick: () => select(item.id),
      })));
      if (!items.length) list.append(emptyMessage(`No ${plural} found.`));
      list.scrollTop = scrollTop;
    } catch (error) {
      if (version !== listVersion) return;
      count.textContent = `Could not load ${plural}`;
      showNotice(error.message, true);
    }
  }

  function showPlaceholder(title, text) {
    detail.hidden = true;
    empty.hidden = false;
    empty.querySelector('h2').textContent = title;
    empty.querySelector('p').textContent = text;
  }

  async function select(id) {
    if (selectedId !== id) detail.parentElement.scrollTop = 0;
    selectedId = id;
    current = null;
    recordRoute(plural, id);
    const version = ++detailVersion;
    showPlaceholder(`Loading ${singular}...`, 'Please wait.');
    load();
    try {
      const context = await request(`api/${plural}/${id}`);
      if (version !== detailVersion) return;
      current = context[singular];
      render(context);
      empty.hidden = true;
      detail.hidden = false;
    } catch (error) {
      if (version !== detailVersion) return;
      showPlaceholder(`Could not load ${singular}`, `Select the ${singular} to try again.`);
      showNotice(error.message, true);
    }
  }

  async function clearSelection() {
    selectedId = null;
    current = null;
    detailVersion++;
    recordRoute(plural, null, { replace: true });
    showPlaceholder(`Select a ${singular}`, hint);
    await load();
  }

  function reloadList() {
    clearTimeout(searchTimer);
    list.scrollTop = 0;
    return load();
  }

  search.addEventListener('input', () => {
    listVersion++;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(reloadList, 200);
  });

  $(`#delete-${singular}`).addEventListener('click', () => {
    if (!current) return;
    const { id } = current;
    confirmDelete({
      title: `Delete ${singular}`,
      text: `${deleteText(current)} This cannot be undone.`,
      operation: async () => {
        await request(`api/${plural}/${id}`, { method: 'DELETE' });
        showNotice(`${singular[0].toUpperCase()}${singular.slice(1)} deleted.`);
        await clearSelection();
      },
    });
  });

  return {
    current: () => current,
    selectedId: () => selectedId,
    isSelected: (id) => selectedId === id,
    select,
    reloadList,
    /** Reloads the view, optionally switching to another entity, or to none with null. */
    show: (id = selectedId) => (id ? select(id) : clearSelection()),
  };
}
