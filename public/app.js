import { campaignsView } from './campaigns.js';
import { companiesView } from './companies.js';
import { contactsView } from './contacts.js';
import { openCurrentRoute, registerView } from './navigation.js';

registerView('contacts', contactsView);
registerView('companies', companiesView);
registerView('campaigns', campaignsView);
openCurrentRoute();
