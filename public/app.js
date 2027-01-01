import { showCampaigns } from './campaigns.js';
import { showCompanies } from './companies.js';
import { showContacts } from './contacts.js';
import { openView, registerView } from './navigation.js';

registerView('contacts', showContacts);
registerView('companies', showCompanies);
registerView('campaigns', showCampaigns);
openView('contacts');
