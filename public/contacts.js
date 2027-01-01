import { $, badge, element, formValues, infoItem, initials, openDialog, request, showNotice, submitForm, websiteLink } from './ui.js';
import { renderCampaigns } from './campaigns.js';
import { createEntityView } from './entity-view.js';
import { openCompany } from './navigation.js';
import { defaultStatusName, loadStatuses, onStatusesChanged, statusBadge } from './statuses.js';

const contactDialog = $('#contact-dialog');
const contactForm = $('#contact-form');
const dealForm = $('#deal-form');
const interactionForm = $('#interaction-form');
let rememberedVerification = false;

const sortedByActivity = () => $('#contact-sort').value.startsWith('activity');

const view = createEntityView({
  singular: 'contact',
  plural: 'contacts',
  hint: 'Choose someone from the list to see their details, deals, and activity.',
  elements: { list: '#contacts', count: '#contact-count', detail: '#detail', empty: '#empty-detail', search: '#search' },
  filters: () => ({
    sort: $('#contact-sort').value,
    ...($('#contact-status').value ? { status: $('#contact-status').value } : {}),
  }),
  toRow: (contact) => ({
    title: contact.name,
    subtitle: contact.company_name || contact.email || 'No company or email',
    extra: sortedByActivity() ? (contact.last_activity ? `Last activity: ${contact.last_activity} UTC` : 'No activity') : undefined,
    trailing: statusBadge(contact.status),
  }),
  render: renderDetail,
  deleteText: ({ name }) => `Delete "${name}", along with all their deals and activity?`,
});

function companyLink(contact) {
  if (!contact.company_id) return null;
  const link = element('button', 'link-button', contact.company_name);
  link.type = 'button';
  link.addEventListener('click', () => openCompany(contact.company_id));
  return link;
}

function renderDetail({ contact, deals, interactions, campaigns }) {
  renderCampaigns($('#contact-campaigns'), $('#contact-campaign-count'), campaigns);
  $('#detail-avatar').textContent = initials(contact.name);
  $('#detail-name').textContent = contact.name;
  $('#detail-subtitle').textContent = [contact.role, contact.company_name].filter(Boolean).join(' at ') || 'No role or company added';
  $('#contact-info').replaceChildren(
    infoItem('Email', contact.email),
    infoItem('Email verification', contact.email_verified ? 'Verified' : 'Not verified'),
    infoItem('Phone', contact.phone),
    infoItem('Status', statusBadge(contact.status)),
    infoItem('Company', companyLink(contact)),
    infoItem('Website', websiteLink(contact.company_website)),
    infoItem('Address', contact.company_address),
    infoItem('Sector', contact.company_sector),
  );

  $('#deal-count').textContent = `(${deals.length})`;
  const dealList = $('#deals');
  dealList.replaceChildren();
  if (!deals.length) dealList.append(element('p', 'empty-list', 'No deals yet. Add an opportunity to get started.'));
  for (const deal of deals) {
    const row = element('div', 'deal-row');
    const description = element('div');
    description.append(element('p', 'deal-title', deal.title), element('p', 'deal-value', `Value: ${Number(deal.value).toLocaleString(undefined, { maximumFractionDigits: 2 })}`));
    const stage = element('select');
    stage.setAttribute('aria-label', `Stage for ${deal.title}`);
    for (const value of ['new', 'qualified', 'proposal', 'won', 'lost']) {
      const option = element('option', '', value[0].toUpperCase() + value.slice(1));
      option.value = value;
      stage.append(option);
    }
    stage.value = deal.stage;
    stage.addEventListener('change', async () => {
      stage.disabled = true;
      try {
        await request(`api/deals/${deal.id}/stage`, { method: 'PATCH', body: JSON.stringify({ stage: stage.value }) });
        showNotice('Deal stage updated.');
        if (view.isSelected(contact.id)) await view.select(contact.id);
      } catch (error) {
        stage.value = deal.stage;
        showNotice(error.message, true);
      } finally {
        stage.disabled = false;
      }
    });
    row.append(description, stage);
    dealList.append(row);
  }

  $('#activity-count').textContent = `(${interactions.length}${interactions.length === 20 ? ', most recent' : ''})`;
  const activityList = $('#interactions');
  activityList.replaceChildren();
  if (!interactions.length) activityList.append(element('p', 'empty-list', 'No activity yet. Log a conversation or note.'));
  for (const activity of interactions) {
    const row = element('div', 'activity-row');
    const title = element('p', 'activity-title');
    title.append(badge(activity.type), document.createTextNode(activity.summary));
    row.append(title, element('p', 'activity-meta', [activity.created_at, activity.agent_id].filter(Boolean).join(' · ')));
    if (activity.next_step || activity.due_date) {
      row.append(element('p', 'activity-next', [activity.next_step && `Next: ${activity.next_step}`, activity.due_date && `Due: ${activity.due_date}`].filter(Boolean).join(' · ')));
    }
    activityList.append(row);
  }
}

function syncVerificationInput() {
  const checkbox = contactForm.elements.email_verified;
  const email = contactForm.elements.email.value.trim();
  const changed = Boolean(contactForm.dataset.contactId) && email !== contactForm.dataset.originalEmail;
  const disabled = !email || changed;
  if (disabled && !checkbox.disabled) rememberedVerification = checkbox.checked;
  if (!disabled && checkbox.disabled) checkbox.checked = rememberedVerification;
  if (disabled) checkbox.checked = false;
  checkbox.disabled = disabled;
}

$('#new-contact').addEventListener('click', () => {
  contactForm.dataset.contactId = '';
  contactForm.elements.status.required = false;
  $('#contact-form-title').textContent = 'New contact';
  $('#contact-form-hint').hidden = false;
  openDialog(contactDialog, contactForm);
  rememberedVerification = false;
  contactForm.elements.email_verified.checked = false;
  syncVerificationInput();
});

$('#edit-contact').addEventListener('click', () => {
  const currentContact = view.current();
  if (!currentContact) return;
  contactForm.dataset.contactId = currentContact.id;
  $('#contact-form-title').textContent = 'Edit contact';
  $('#contact-form-hint').hidden = true;
  openDialog(contactDialog, contactForm);
  for (const field of ['name', 'email', 'phone', 'role', 'company_name', 'status']) {
    contactForm.elements[field].value = currentContact[field] || (field === 'status' ? defaultStatusName() : '');
  }
  contactForm.elements.status.required = true;
  contactForm.dataset.originalEmail = currentContact.email || '';
  rememberedVerification = Boolean(currentContact.email_verified);
  contactForm.elements.email_verified.checked = rememberedVerification;
  contactForm.elements.email_verified.disabled = false;
  syncVerificationInput();
});

async function suggestCompanies() {
  const input = contactForm.elements.company_name;
  const query = input.value.trim();
  try {
    const companies = await request(`api/companies?${new URLSearchParams({ q: query })}`);
    if (query !== input.value.trim()) return;
    $('#company-options').replaceChildren(...companies.map(({ name }) => {
      const option = element('option');
      option.value = name;
      return option;
    }));
  } catch {
    // Suggestions are optional; saving reports any real problem.
  }
}

for (const type of ['focus', 'input']) contactForm.elements.company_name.addEventListener(type, suggestCompanies);

contactForm.elements.email.addEventListener('input', syncVerificationInput);

contactForm.addEventListener('submit', (event) => {
  event.preventDefault();
  submitForm(contactForm, async () => {
    const values = formValues(contactForm);
    delete values.email_verified;
    if (!values.name) throw new Error('Name is required.');
    const id = contactForm.dataset.contactId;
    const payload = id
      ? { ...values, email: values.email || null, phone: values.phone || null, role: values.role || null, company_name: values.company_name || null, email_verified: contactForm.elements.email_verified.checked }
      : { ...Object.fromEntries(Object.entries(values).filter(([, value]) => value !== '')), ...(contactForm.elements.email_verified.checked ? { email_verified: true } : {}) };
    const saved = await request(id ? `api/contacts/${id}` : 'api/contacts', { method: id ? 'PUT' : 'POST', body: JSON.stringify(payload) });
    contactDialog.close();
    showNotice('Contact saved.');
    await view.select(saved.id);
  });
});

$('#new-deal').addEventListener('click', () => openDialog($('#deal-dialog'), dealForm));
dealForm.addEventListener('submit', (event) => {
  event.preventDefault();
  submitForm(dealForm, async () => {
    const { id } = view.current();
    const values = formValues(dealForm);
    if (!values.title) throw new Error('Deal name is required.');
    await request('api/deals', { method: 'POST', body: JSON.stringify({ ...values, value: Number(values.value), contact_id: id }) });
    $('#deal-dialog').close();
    showNotice('Deal added.');
    if (view.isSelected(id)) await view.select(id);
  });
});

$('#new-interaction').addEventListener('click', () => openDialog($('#interaction-dialog'), interactionForm));
interactionForm.addEventListener('submit', (event) => {
  event.preventDefault();
  submitForm(interactionForm, async () => {
    const { id } = view.current();
    const values = formValues(interactionForm);
    if (!values.summary) throw new Error('Summary is required.');
    const payload = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== ''));
    await request('api/interactions', { method: 'POST', body: JSON.stringify({ ...payload, contact_id: id }) });
    $('#interaction-dialog').close();
    showNotice('Activity logged.');
    if (view.isSelected(id)) await view.select(id);
  });
});

for (const selector of ['#contact-sort', '#contact-status']) $(selector).addEventListener('change', view.reloadList);

onStatusesChanged(() => view.show());

let showVersion = 0;

/** Statuses load first, because the filter and the badges need them. */
async function show(id) {
  const version = ++showVersion;
  try {
    await loadStatuses();
  } catch (error) {
    showNotice(error.message, true);
  }
  if (version === showVersion) await view.show(id);
}

export const contactsView = { show, selectedId: view.selectedId };
