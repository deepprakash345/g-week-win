import { createGoogleOAuthApi } from '../google-oauth/index.js';
import { createMockApi } from './mock.js';
import { renderDestination } from './destination.js';

export function createGoogleSheetsApi(options) {
  return createGoogleOAuthApi(options, 'google-sheet');
}

export default {
  id: 'google-sheet',
  name: 'Google Sheets',
  authName: 'Google',
  iconUrl: new URL('../../icons/gsheet.png', import.meta.url).href,
  description: 'Authorize access to Google spreadsheets for this site.',
  attemptLifetimeMinutes: 10,
  createApi: createGoogleSheetsApi,
  createMockApi,
  renderMockDestination: renderDestination,
};
