import { $, badge, confirmDelete, contactCount, element, emptyMessage, formValues, infoItem, initials, listRow, openDialog, request, showNotice, submitForm, websiteLink } from './ui.js';
import { openContact, refreshCounts } from './navigation.js';
import { statusBadge } from './statuses.js';

const list = $('#companies');
const detail = $('#company-detail');
const empty = $('#company-empty');
const dialog = $('#company-dialog');
const form = $('#company-form');
let selectedId = null;
let currentCompany = null;
let searchVersion = 0;
let detailVersion = 0;

async function loadCompanies() {
  refreshCounts();
  const version = ++searchVersion;
  try {
    const companies = await request(`api/companies?${new URLSearchParams({ q: $('#company-search').value.trim() })}`);
    if (version !== searchVersion) return;
    $('#company-count').textContent = `${companies.length} ${companies.length === 1 ? 'company' : 'companies'}${companies.length === 50 ? ' (first 50)' : ''}`;
    const { scrollTop } = list;
    list.replaceChildren(...companies.map((company) => listRow({
      title: company.name,
      subtitle: company.sector || company.website || 'No details yet',
      trailing: element('span', 'badge', contactCount(company.contact_count)),
      selected: company.id === selectedId,
      onClick: () => selectCompany(company.id),
    })));
    if (!companies.length) list.append(emptyMessage('No companies found.'));
    list.scrollTop = scrollTop;
  } catch (error) {
    if (version !== searchVersion) return;
    $('#company-count').textContent = 'Could not load companies';
    showNotice(error.message, true);
  }
}

function showPlaceholder(title, text) {
  detail.hidden = true;
  empty.hidden = false;
  empty.querySelector('h2').textContent = title;
  empty.querySelector('p').textContent = text;
}

async function selectCompany(id) {
  if (selectedId !== id) detail.parentElement.scrollTop = 0;
  selectedId = id;
  currentCompany = null;
  const version = ++detailVersion;
  showPlaceholder('Loading company...', 'Please wait.');
  loadCompanies();
  try {
    const context = await request(`api/companies/${id}`);
    if (version !== detailVersion) return;
    currentCompany = context.company;
    renderDetail(context);
    empty.hidden = true;
    detail.hidden = false;
  } catch (error) {
    if (version !== detailVersion) return;
    showPlaceholder('Could not load company', 'Select the company to try again.');
    showNotice(error.message, true);
  }
}

function dealRow(deal) {
  const row = element('div', 'deal-row');
  const description = element('div');
  const value = Number(deal.value).toLocaleString(undefined, { maximumFractionDigits: 2 });
  description.append(element('p', 'deal-title', deal.title), element('p', 'deal-value', [deal.contact_name, `Value: ${value}`].filter(Boolean).join(' · ')));
  row.append(description, badge(deal.stage));
  return row;
}

function renderDetail({ company, contacts, deals }) {
  $('#company-avatar').textContent = initials(company.name);
  $('#company-name').textContent = company.name;
  $('#company-subtitle').textContent = company.sector || 'No sector added';
  $('#company-info').replaceChildren(
    infoItem('Website', websiteLink(company.website)),
    infoItem('Address', company.address),
    infoItem('Sector', company.sector),
  );
  $('#delete-company').disabled = contacts.length > 0;
  $('#delete-company').title = contacts.length ? 'Only companies without contacts can be deleted' : '';
  $('#company-contact-count').textContent = `(${contacts.length})`;
  $('#company-contacts').replaceChildren(...contacts.map((contact) => listRow({
    title: contact.name,
    subtitle: [contact.role, contact.email].filter(Boolean).join(' · ') || 'No role or email',
    trailing: statusBadge(contact.status),
    onClick: () => openContact(contact.id),
  })));
  if (!contacts.length) $('#company-contacts').append(emptyMessage('No contacts yet. Set this company on a contact to link them.'));
  $('#company-deal-count').textContent = `(${deals.length})`;
  $('#company-deals').replaceChildren(...deals.map(dealRow));
  if (!deals.length) $('#company-deals').append(emptyMessage('No deals yet. Deals are added from a contact.'));
}

function openForm(company) {
  $('#company-form-title').textContent = company ? 'Edit company' : 'New company';
  openDialog(dialog, form);
  form.dataset.companyId = company?.id ?? '';
  for (const field of ['name', 'website', 'address', 'sector']) form.elements[field].value = company?.[field] ?? '';
}

$('#new-company').addEventListener('click', () => openForm(null));
$('#edit-company').addEventListener('click', () => {
  if (currentCompany) openForm(currentCompany);
});

$('#delete-company').addEventListener('click', () => {
  if (!currentCompany) return;
  const { id, name } = currentCompany;
  confirmDelete({
    title: 'Delete company',
    text: `Delete "${name}" and its details? This cannot be undone.`,
    operation: async () => {
      await request(`api/companies/${id}`, { method: 'DELETE' });
      selectedId = null;
      currentCompany = null;
      detailVersion++;
      showPlaceholder('Select a company', 'Choose one from the list to see its details, contacts, and deals.');
      showNotice('Company deleted.');
      await loadCompanies();
    },
  });
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  submitForm(form, async () => {
    const { name, ...details } = formValues(form);
    if (!name) throw new Error('Name is required.');
    const payload = { name, ...Object.fromEntries(Object.entries(details).map(([key, value]) => [key, value || null])) };
    const id = form.dataset.companyId;
    const saved = await request(id ? `api/companies/${id}` : 'api/companies', { method: id ? 'PATCH' : 'POST', body: JSON.stringify(payload) });
    dialog.close();
    showNotice('Company saved.');
    await selectCompany(saved.id);
  });
});

let searchTimer;
$('#company-search').addEventListener('input', () => {
  searchVersion++;
  clearTimeout(searchTimer);
  list.scrollTop = 0;
  searchTimer = setTimeout(loadCompanies, 200);
});

/** Reloads the view, optionally switching to another company. */
export function showCompanies(id = selectedId) {
  return id ? selectCompany(id) : loadCompanies();
}
