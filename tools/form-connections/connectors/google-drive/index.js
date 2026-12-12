import { createGoogleOAuthApi } from '../google-oauth/index.js';
import { createMockApi } from './mock.js';

export function createGoogleDriveApi(options) {
  return createGoogleOAuthApi(options, 'google-drive');
}

export default {
  id: 'google-drive',
  name: 'Google Drive',
  authName: 'Google Drive',
  icon: 'GD',
  description: 'Authorize access to Google Drive files for this site.',
  attemptLifetimeMinutes: 10,
  createApi: createGoogleDriveApi,
  createMockApi,
};
