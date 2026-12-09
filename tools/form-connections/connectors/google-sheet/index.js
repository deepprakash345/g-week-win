import { createClient, ApiError } from '../../api.js';
import { createMockApi } from './mock.js';
import { renderDestination } from './destination.js';

const BASE_PATH = '/connections/google-sheet';

export function createGoogleSheetsApi(options) {
  const call = createClient(options);
  return {
    listConnections: ({ org, site }) => call('GET', `${BASE_PATH}/${encodeURIComponent(org)}/${encodeURIComponent(site)}`)
      .then((data) => {
        if (!Array.isArray(data) || data.length > 1 || data.some((c) => !c
          || c.type !== 'google-sheet' || typeof c.status !== 'string' || !c.status
          || typeof c.connectedAt !== 'string' || !Number.isFinite(Date.parse(c.connectedAt)))) {
          throw new ApiError(502, 'Invalid connections response from the collector.');
        }
        return data;
      }),
    startConnection: async ({ org, site }) => {
      const data = await call('POST', `${BASE_PATH}/start`, { body: { org, site } });
      let url;
      try {
        url = new URL(data?.url);
      } catch (e) {
        throw new ApiError(502, 'Invalid Google authorization URL from the collector.');
      }
      if (url.protocol !== 'https:' || url.username || url.password) {
        throw new ApiError(502, 'Invalid Google authorization URL from the collector.');
      }
      return { url: url.href };
    },
    getAttempt: ({ org, site }) => call('GET', `${BASE_PATH}/currentAttempt/${encodeURIComponent(org)}/${encodeURIComponent(site)}`),
  };
}

export default {
  id: 'google-sheet',
  name: 'Google Sheets',
  authName: 'Google',
  icon: 'GS',
  description: 'Authorize access to Google spreadsheets for this site.',
  attemptLifetimeMinutes: 10,
  createApi: createGoogleSheetsApi,
  createMockApi,
  renderMockDestination: renderDestination,
};
