import { showCompanies } from './companies.js';
import { showContacts } from './contacts.js';
import { openView, registerView } from './navigation.js';

registerView('contacts', showContacts);
registerView('companies', showCompanies);
openView('contacts');
