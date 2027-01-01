import { $, badge, contactCount, element, emptyMessage, formValues, infoItem, initials, listRow, openDialog, request, showNotice, submitForm, websiteLink } from './ui.js';
import { renderCampaigns } from './campaigns.js';
import { createEntityView } from './entity-view.js';
import { openContact } from './navigation.js';
import { statusBadge } from './statuses.js';

const dialog = $('#company-dialog');
const form = $('#company-form');

const view = createEntityView({
  singular: 'company',
  plural: 'companies',
  hint: 'Choose one from the list to see its details, contacts, and deals.',
  elements: { list: '#companies', count: '#company-count', detail: '#company-detail', empty: '#company-empty', search: '#company-search' },
  toRow: (company) => ({
    title: company.name,
    subtitle: company.sector || company.website || 'No details yet',
    trailing: element('span', 'badge', contactCount(company.contact_count)),
  }),
  render: renderDetail,
  deleteText: ({ name }) => `Delete "${name}" and its details?`,
});

function dealRow(deal) {
  const row = element('div', 'deal-row');
  const description = element('div');
  const value = Number(deal.value).toLocaleString(undefined, { maximumFractionDigits: 2 });
  description.append(element('p', 'deal-title', deal.title), element('p', 'deal-value', [deal.contact_name, `Value: ${value}`].filter(Boolean).join(' · ')));
  row.append(description, badge(deal.stage));
  return row;
}

function renderDetail({ company, contacts, deals, campaigns }) {
  renderCampaigns($('#company-campaigns'), $('#company-campaign-count'), campaigns);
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
  if (view.current()) openForm(view.current());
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
    await view.select(saved.id);
  });
});

export const showCompanies = view.show;
