const $ = (selector) => document.querySelector(selector);
const contactsList = $('#contacts');
const detail = $('#detail');
const notice = $('#notice');
const contactDialog = $('#contact-dialog');
const contactForm = $('#contact-form');
const sectorForm = $('#sector-form');
const dealForm = $('#deal-form');
const interactionForm = $('#interaction-form');
let selectedId = null;
let currentContact = null;
let searchVersion = 0;
let detailVersion = 0;
let rememberedVerification = false;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function showNotice(message, isError = false) {
  notice.textContent = message;
  notice.classList.toggle('error', isError);
  notice.hidden = false;
}

async function request(path, options = {}) {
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

function initials(name) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
}

function badge(value) {
  return element('span', `badge ${value || ''}`, value || 'Unknown');
}

async function loadContacts() {
  const version = ++searchVersion;
  try {
    const params = new URLSearchParams({ q: $('#search').value.trim(), sort: $('#contact-sort').value });
    if ($('#contact-status').value) params.set('status', $('#contact-status').value);
    const contacts = await request(`/api/contacts?${params}`);
    if (version !== searchVersion) return;
    $('#contact-count').textContent = `${contacts.length} ${contacts.length === 1 ? 'contact' : 'contacts'}${contacts.length === 50 ? ' (first 50)' : ''}`;
    const scrollTop = contactsList.scrollTop;
    contactsList.replaceChildren();
    if (!contacts.length) {
      contactsList.append(element('p', 'empty-list', 'No contacts found.'));
      return;
    }
    for (const contact of contacts) {
      const row = element('button', `contact-row${contact.id === selectedId ? ' selected' : ''}`);
      row.type = 'button';
      row.setAttribute('aria-pressed', String(contact.id === selectedId));
      const main = element('span', 'contact-main');
      main.append(element('strong', '', contact.name), element('span', '', contact.company_name || contact.email || 'No company or email'));
      if ($('#contact-sort').value.startsWith('activity')) {
        main.append(element('span', 'contact-activity', contact.last_activity ? `Last activity: ${contact.last_activity} UTC` : 'No activity'));
      }
      row.append(element('span', 'avatar', initials(contact.name)), main, badge(contact.status));
      row.addEventListener('click', () => selectContact(contact.id));
      contactsList.append(row);
    }
    contactsList.scrollTop = scrollTop;
  } catch (error) {
    if (version === searchVersion) {
      $('#contact-count').textContent = 'Could not load contacts';
      showNotice(error.message, true);
    }
  }
}

async function selectContact(id) {
  if (selectedId !== id) document.querySelector('.detail-panel').scrollTop = 0;
  selectedId = id;
  currentContact = null;
  const version = ++detailVersion;
  detail.hidden = true;
  $('#empty-detail').hidden = false;
  $('#empty-detail h2').textContent = 'Loading contact...';
  $('#empty-detail p').textContent = 'Please wait.';
  loadContacts();
  try {
    const context = await request(`/api/contacts/${id}`);
    if (version !== detailVersion) return;
    currentContact = context.contact;
    renderDetail(context);
    $('#empty-detail').hidden = true;
    detail.hidden = false;
  } catch (error) {
    if (version !== detailVersion) return;
    $('#empty-detail h2').textContent = 'Could not load contact';
    $('#empty-detail p').textContent = 'Select the contact to try again.';
    showNotice(error.message, true);
  }
}

function renderDetail({ contact, deals, interactions }) {
  $('#detail-avatar').textContent = initials(contact.name);
  $('#detail-name').textContent = contact.name;
  $('#detail-subtitle').textContent = [contact.role, contact.company_name].filter(Boolean).join(' at ') || 'No role or company added';
  const info = $('#contact-info');
  info.replaceChildren();
  for (const [label, value] of [['Email', contact.email], ['Email verification', contact.email_verified ? 'Verified' : 'Not verified'], ['Phone', contact.phone], ['Company', contact.company_name], ['Sector', contact.company_sector], ['Status', contact.status]]) {
    const item = element('div');
    item.append(element('span', 'info-label', label));
    item.append(label === 'Status' ? badge(value) : element('span', 'info-value', value || 'Not added'));
    if (label === 'Sector' && contact.company_id) {
      const edit = element('button', 'sector-edit', 'Edit sector');
      edit.type = 'button';
      edit.addEventListener('click', () => {
        openDialog($('#sector-dialog'), sectorForm);
        sectorForm.dataset.companyId = contact.company_id;
        sectorForm.elements.sector.value = contact.company_sector || '';
        $('#sector-hint').textContent = contact.company_name;
      });
      item.append(edit);
    }
    info.append(item);
  }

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
        await request(`/api/deals/${deal.id}/stage`, { method: 'PATCH', body: JSON.stringify({ stage: stage.value }) });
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

function openDialog(dialog, form) {
  form.reset();
  form.querySelector('.form-error').hidden = true;
  dialog.showModal();
}

function formValues(form) {
  return Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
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

async function submitForm(form, operation) {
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
    contactForm.elements[field].value = currentContact[field] || (field === 'status' ? 'lead' : '');
  }
  contactForm.elements.status.required = true;
  contactForm.dataset.originalEmail = currentContact.email || '';
  rememberedVerification = Boolean(currentContact.email_verified);
  contactForm.elements.email_verified.checked = rememberedVerification;
  contactForm.elements.email_verified.disabled = false;
  syncVerificationInput();
});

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
    const saved = await request(id ? `/api/contacts/${id}` : '/api/contacts', { method: id ? 'PUT' : 'POST', body: JSON.stringify(payload) });
    contactDialog.close();
    showNotice('Contact saved.');
    await selectContact(saved.id);
  });
});

sectorForm.addEventListener('submit', (event) => {
  event.preventDefault();
  submitForm(sectorForm, async () => {
    const companyId = sectorForm.dataset.companyId;
    const contactId = selectedId;
    const { sector } = formValues(sectorForm);
    await request(`/api/companies/${companyId}/sector`, { method: 'PATCH', body: JSON.stringify({ sector: sector || null }) });
    $('#sector-dialog').close();
    showNotice('Company sector saved.');
    if (selectedId === contactId) await selectContact(contactId);
  });
});

$('#new-deal').addEventListener('click', () => openDialog($('#deal-dialog'), dealForm));
dealForm.addEventListener('submit', (event) => {
  event.preventDefault();
  submitForm(dealForm, async () => {
    const id = selectedId;
    const values = formValues(dealForm);
    if (!values.title) throw new Error('Deal name is required.');
    await request('/api/deals', { method: 'POST', body: JSON.stringify({ ...values, value: Number(values.value), contact_id: id }) });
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
    await request('/api/interactions', { method: 'POST', body: JSON.stringify({ ...payload, contact_id: id }) });
    $('#interaction-dialog').close();
    showNotice('Activity logged.');
    if (selectedId === id) await selectContact(id);
  });
});

document.querySelectorAll('[data-close]').forEach((button) => {
  button.addEventListener('click', () => document.getElementById(button.dataset.close).close());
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

loadContacts();
