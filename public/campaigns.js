import { $, countOf, element, emptyMessage, formValues, listRow, openDialog, request, showNotice, submitForm } from './ui.js';
import { createEntityView } from './entity-view.js';
import { openCampaign, openCompany, openContact } from './navigation.js';
import { statusBadge } from './statuses.js';

/** What the members of a campaign are, by its focus. */
const FOCUS = {
  individual: {
    label: 'Individuals',
    plural: 'contacts',
    open: openContact,
    subtitle: (contact) => [contact.role, contact.company_name].filter(Boolean).join(' at ') || contact.email || 'No role or company',
    trailing: (contact) => statusBadge(contact.status),
  },
  organisation: {
    label: 'Organisations',
    plural: 'companies',
    open: openCompany,
    subtitle: (company) => company.sector || company.website || 'No details yet',
    trailing: () => '',
  },
};

const dialog = $('#campaign-dialog');
const form = $('#campaign-form');
const memberDialog = $('#member-dialog');
const memberSearch = $('#member-search');
const memberError = $('#member-error');
let memberIds = new Set();
let memberVersion = 0;
let shownIds = [];

const memberCount = ({ member_count: count }) => element('span', 'badge', countOf(count, 'member', 'members'));

const view = createEntityView({
  singular: 'campaign',
  plural: 'campaigns',
  hint: 'Choose one from the list to see who is in it.',
  elements: { list: '#campaigns', count: '#campaign-count', detail: '#campaign-detail', empty: '#campaign-empty', search: '#campaign-search' },
  toRow: (campaign) => ({ title: campaign.name, subtitle: FOCUS[campaign.focus].label, trailing: memberCount(campaign) }),
  render: renderDetail,
  deleteText: ({ name }) => `Delete "${name}"? Its members are not deleted.`,
});

function memberRow(campaign, member) {
  const focus = FOCUS[campaign.focus];
  const row = element('div', 'member-row');
  const remove = element('button', 'icon-button', '×');
  remove.type = 'button';
  remove.title = `Remove ${member.name} from this campaign`;
  remove.setAttribute('aria-label', remove.title);
  remove.addEventListener('click', async () => {
    remove.disabled = true;
    try {
      await request(`api/campaigns/${campaign.id}/members/${member.id}`, { method: 'DELETE' });
      showNotice(`${member.name} removed from the campaign.`);
      if (view.isSelected(campaign.id)) await view.select(campaign.id);
    } catch (error) {
      remove.disabled = false;
      showNotice(error.message, true);
    }
  });
  row.append(listRow({
    title: member.name, subtitle: focus.subtitle(member), trailing: focus.trailing(member), onClick: () => focus.open(member.id),
  }), remove);
  return row;
}

function renderDetail({ campaign, members }) {
  memberIds = new Set(members.map(({ id }) => id));
  const focus = FOCUS[campaign.focus];
  $('#campaign-name').textContent = campaign.name;
  $('#campaign-subtitle').textContent = `Focused on ${focus.label.toLowerCase()} · Created ${campaign.created_at.slice(0, 10)}`;
  $('#member-heading').textContent = focus.label;
  $('#member-count').textContent = `(${members.length})`;
  $('#campaign-members').replaceChildren(...members.map((member) => memberRow(campaign, member)));
  if (!members.length) $('#campaign-members').append(emptyMessage(`No ${focus.plural} in this campaign yet.`));
}

/** Shows the campaigns that a contact or company is in. */
export function renderCampaigns(container, countNode, campaigns) {
  countNode.textContent = `(${campaigns.length})`;
  container.replaceChildren(...campaigns.map((campaign) => listRow({
    title: campaign.name, subtitle: `Created ${campaign.created_at.slice(0, 10)}`, trailing: memberCount(campaign), onClick: () => openCampaign(campaign.id),
  })));
  if (!campaigns.length) container.append(emptyMessage('Not in any campaigns.'));
}

function openForm(campaign) {
  $('#campaign-form-title').textContent = campaign ? 'Edit campaign' : 'New campaign';
  openDialog(dialog, form);
  form.dataset.campaignId = campaign?.id ?? '';
  form.elements.name.value = campaign?.name ?? '';
  form.elements.focus.value = campaign?.focus ?? 'individual';
  const locked = Boolean(campaign?.member_count);
  form.elements.focus.disabled = locked;
  $('#focus-hint').hidden = !locked;
}

$('#new-campaign').addEventListener('click', () => openForm(null));
$('#edit-campaign').addEventListener('click', () => {
  if (view.current()) openForm(view.current());
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  submitForm(form, async () => {
    const values = formValues(form);
    if (!values.name) throw new Error('Name is required.');
    const id = form.dataset.campaignId;
    const saved = await request(id ? `api/campaigns/${id}` : 'api/campaigns', { method: id ? 'PATCH' : 'POST', body: JSON.stringify(values) });
    dialog.close();
    showNotice('Campaign saved.');
    await view.select(saved.id);
  });
});

function showMemberError(message) {
  memberError.textContent = message;
  memberError.hidden = !message;
}

async function addMembers(ids) {
  showMemberError('');
  try {
    await request(`api/campaigns/${view.current().id}/members`, { method: 'POST', body: JSON.stringify({ member_ids: ids }) });
    for (const id of ids) memberIds.add(id);
  } catch (error) {
    showMemberError(error.message);
  }
  await loadCandidates();
}

function candidateRow(focus, candidate) {
  const row = element('div', 'candidate-row');
  const text = element('div', 'contact-main');
  text.append(element('strong', '', candidate.name), element('span', '', focus.subtitle(candidate)));
  const added = memberIds.has(candidate.id);
  const add = element('button', 'button secondary small', added ? 'Added' : 'Add');
  add.type = 'button';
  add.disabled = added;
  add.setAttribute('aria-label', `${added ? 'Added' : 'Add'} ${candidate.name}`);
  add.addEventListener('click', () => {
    add.disabled = true;
    addMembers([candidate.id]);
  });
  row.append(text, add);
  return row;
}

async function loadCandidates() {
  const focus = FOCUS[view.current().focus];
  const version = ++memberVersion;
  try {
    const candidates = await request(`api/${focus.plural}?${new URLSearchParams({ q: memberSearch.value.trim() })}`);
    if (version !== memberVersion) return;
    shownIds = candidates.map(({ id }) => id).filter((id) => !memberIds.has(id));
    $('#add-all-members').textContent = `Add all ${shownIds.length} shown`;
    $('#add-all-members').disabled = !shownIds.length;
    $('#member-candidates').replaceChildren(...candidates.map((candidate) => candidateRow(focus, candidate)));
    if (!candidates.length) $('#member-candidates').append(emptyMessage(`No ${focus.plural} found.`));
  } catch (error) {
    if (version === memberVersion) showMemberError(error.message);
  }
}

$('#add-members').addEventListener('click', () => {
  if (!view.current()) return;
  const { plural } = FOCUS[view.current().focus];
  $('#member-dialog-title').textContent = `Add ${plural}`;
  memberSearch.value = '';
  memberSearch.placeholder = `Search ${plural}`;
  showMemberError('');
  $('#member-candidates').replaceChildren();
  memberDialog.showModal();
  memberSearch.focus();
  loadCandidates();
});

$('#add-all-members').addEventListener('click', (event) => {
  event.currentTarget.disabled = true;
  addMembers(shownIds);
});

let searchTimer;
memberSearch.addEventListener('input', () => {
  memberVersion++;
  clearTimeout(searchTimer);
  // Until the results match the search again, "add all" would add the wrong ones.
  $('#add-all-members').disabled = true;
  searchTimer = setTimeout(loadCandidates, 200);
});

memberDialog.addEventListener('close', () => {
  clearTimeout(searchTimer);
  memberVersion++;
  view.show();
});

export const showCampaigns = view.show;
