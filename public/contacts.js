import { $, badge, confirmDelete, element, formValues, infoItem, initials, listRow, openDialog, request, showNotice, submitForm, websiteLink } from './ui.js';
import { openCompany, refreshCounts } from './navigation.js';
import { defaultStatusName, loadStatuses, onStatusesChanged, statusBadge } from './statuses.js';

const contactsList = $('#contacts');
const detail = $('#detail');
const contactDialog = $('#contact-dialog');
const contactForm = $('#contact-form');
const dealForm = $('#deal-form');
const interactionForm = $('#interaction-form');
let selectedId = null;
let currentContact = null;
let searchVersion = 0;
let detailVersion = 0;
let rememberedVerification = false;

async function loadContacts() {
  refreshCounts();
  const version = ++searchVersion;
  try {
    const params = new URLSearchParams({ q: $('#search').value.trim(), sort: $('#contact-sort').value });
    if ($('#contact-status').value) params.set('status', $('#contact-status').value);
    const contacts = await request(`api/contacts?${params}`);
    if (version !== searchVersion) return;
    $('#contact-count').textContent = `${contacts.length} ${contacts.length === 1 ? 'contact' : 'contacts'}${contacts.length === 50 ? ' (first 50)' : ''}`;
    const scrollTop = contactsList.scrollTop;
    contactsList.replaceChildren();
    if (!contacts.length) {
      contactsList.append(element('p', 'empty-list', 'No contacts found.'));
      return;
    }
    for (const contact of contacts) {
      const activity = contact.last_activity ? `Last activity: ${contact.last_activity} UTC` : 'No activity';
      contactsList.append(listRow({
        title: contact.name,
        subtitle: contact.company_name || contact.email || 'No company or email',
        extra: $('#contact-sort').value.startsWith('activity') ? activity : undefined,
        trailing: statusBadge(contact.status),
        selected: contact.id === selectedId,
        onClick: () => selectContact(contact.id),
      }));
    }
    contactsList.scrollTop = scrollTop;
  } catch (error) {
    if (version === searchVersion) {
      $('#contact-count').textContent = 'Could not load contacts';
      showNotice(error.message, true);
    }
  }
}

function showPlaceholder(title, text) {
  detail.hidden = true;
  $('#empty-detail').hidden = false;
  $('#empty-detail h2').textContent = title;
  $('#empty-detail p').textContent = text;
}

async function selectContact(id) {
  if (selectedId !== id) detail.parentElement.scrollTop = 0;
  selectedId = id;
  currentContact = null;
  const version = ++detailVersion;
  showPlaceholder('Loading contact...', 'Please wait.');
  loadContacts();
  try {
    const context = await request(`api/contacts/${id}`);
    if (version !== detailVersion) return;
    currentContact = context.contact;
    renderDetail(context);
    $('#empty-detail').hidden = true;
    detail.hidden = false;
  } catch (error) {
    if (version !== detailVersion) return;
    showPlaceholder('Could not load contact', 'Select the contact to try again.');
    showNotice(error.message, true);
  }
}

function companyLink(contact) {
  if (!contact.company_id) return null;
  const link = element('button', 'link-button', contact.company_name);
  link.type = 'button';
  link.addEventListener('click', () => openCompany(contact.company_id));
  return link;
}

function renderDetail({ contact, deals, interactions }) {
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
        if (selectedId === contact.id) await selectContact(contact.id);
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

$('#delete-contact').addEventListener('click', () => {
  if (!currentContact) return;
  const { id, name } = currentContact;
  confirmDelete({
    title: 'Delete contact',
    text: `Delete "${name}", along with all their deals and activity? This cannot be undone.`,
    operation: async () => {
      await request(`api/contacts/${id}`, { method: 'DELETE' });
      selectedId = null;
      currentContact = null;
      detailVersion++;
      showPlaceholder('Select a contact', 'Choose someone from the list to see their details, deals, and activity.');
      showNotice('Contact deleted.');
      await loadContacts();
    },
  });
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
    await selectContact(saved.id);
  });
});

$('#new-deal').addEventListener('click', () => openDialog($('#deal-dialog'), dealForm));
dealForm.addEventListener('submit', (event) => {
  event.preventDefault();
  submitForm(dealForm, async () => {
    const id = selectedId;
    const values = formValues(dealForm);
    if (!values.title) throw new Error('Deal name is required.');
    await request('api/deals', { method: 'POST', body: JSON.stringify({ ...values, value: Number(values.value), contact_id: id }) });
    $('#deal-dialog').close();
    showNotice('Deal added.');
    if (selectedId === id) await selectContact(id);
  });
});

$('#new-interaction').addEventListener('click', () => openDialog($('#interaction-dialog'), interactionForm));
interactionForm.addEventListener('submit', (event) => {
  event.preventDefault();
  submitForm(interactionForm, async () => {
    const id = selectedId;
    const values = formValues(interactionForm);
    if (!values.summary) throw new Error('Summary is required.');
    const payload = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== ''));
    await request('api/interactions', { method: 'POST', body: JSON.stringify({ ...payload, contact_id: id }) });
    $('#interaction-dialog').close();
    showNotice('Activity logged.');
    if (selectedId === id) await selectContact(id);
  });
});

let searchTimer;
$('#search').addEventListener('input', () => {
  searchVersion++;
  clearTimeout(searchTimer);
  contactsList.scrollTop = 0;
  searchTimer = setTimeout(loadContacts, 200);
});

for (const selector of ['#contact-sort', '#contact-status']) {
  $(selector).addEventListener('change', () => {
    clearTimeout(searchTimer);
    contactsList.scrollTop = 0;
    loadContacts();
  });
}

onStatusesChanged(() => (selectedId ? selectContact(selectedId) : loadContacts()));

/** Reloads the view, optionally switching to another contact. */
export async function showContacts(id = selectedId) {
  try {
    await loadStatuses();
  } catch (error) {
    showNotice(error.message, true);
  }
  return id ? selectContact(id) : loadContacts();
}
