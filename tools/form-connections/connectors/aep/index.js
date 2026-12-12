import { createClient, ApiError } from '../../api.js';
import { renderConnection } from './connection.js';
import { renderDestination } from './destination.js';
import { createMockApi } from './mock.js';

function invalid(message) {
  throw new ApiError(502, `Invalid AEP ${message} response from the collector.`);
}

function isConnection(value) {
  return value?.type === 'aep' && value.status === 'connected'
    && ['imsOrgId', 'sandboxName', 'revision', 'connectedAt', 'lastValidatedAt']
      .every((key) => typeof value[key] === 'string' && value[key])
    && Number.isFinite(Date.parse(value.connectedAt))
    && Number.isFinite(Date.parse(value.lastValidatedAt));
}

function isDestination(value) {
  return value && ['formKey', 'revision', 'schemaId', 'datasetId', 'flowId', 'inletUrl']
    .every((key) => typeof value[key] === 'string' && value[key])
    && Array.isArray(value.mapping) && value.mapping.length > 0
    && value.mapping.every((entry) => entry && ['source', 'target', 'type']
      .every((key) => typeof entry[key] === 'string' && entry[key]));
}

export function createAepApi(options) {
  let managementToken;
  const call = createClient({
    ...options,
    getToken: () => managementToken || options.getToken?.(),
  });
  const path = ({ org, site }) => `/connections/aep/${encodeURIComponent(org)}/${encodeURIComponent(site)}`;
  const query = (values) => {
    const params = new URLSearchParams();
    Object.entries(values).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') params.set(key, value);
    });
    return `?${params}`;
  };
  async function page(tenant, resource, filters = {}) {
    const result = await call('GET', `${path(tenant)}/${resource}${query(filters)}`);
    if (!Array.isArray(result?.items)
      || !(result.nextCursor === null || typeof result.nextCursor === 'string')
      || result.items.some((entry) => !entry || typeof entry.id !== 'string' || !entry.id)) {
      invalid(resource);
    }
    return result;
  }
  return {
    setManagementToken: (token) => { managementToken = token.trim(); },
    listConnections: async (tenant) => {
      const result = await call('GET', path(tenant));
      if (!Array.isArray(result) || result.length > 1 || result.some((c) => !isConnection(c))) {
        invalid('connections');
      }
      return result;
    },
    connect: async (tenant, credentials) => {
      const result = await call('POST', `${path(tenant)}/connect`, { body: credentials });
      if (!isConnection(result)) invalid('connection');
      return result;
    },
    listSchemas: (tenant, cursor) => page(tenant, 'schemas', { cursor }),
    getSchema: async (tenant, schemaId) => {
      const result = await call('GET', `${path(tenant)}/schema${query({ schemaId })}`);
      if (typeof result?.id !== 'string' || !Array.isArray(result.fields)
        || result.fields.some((field) => typeof field?.path !== 'string'
          || !['string', 'number', 'integer', 'boolean'].includes(field.type))) {
        invalid('schema');
      }
      return result;
    },
    listDatasets: (tenant, schemaId, cursor) => page(tenant, 'datasets', { schemaId, cursor }),
    listFlows: (tenant, datasetId, cursor) => page(tenant, 'flows', { datasetId, cursor }),
    getDestination: async (tenant, formKey) => {
      const result = await call('GET', `${path(tenant)}/destination${query({ formKey })}`);
      if (!isDestination(result)) invalid('destination');
      return result;
    },
    saveDestination: async (tenant, destination) => {
      const result = await call('PUT', `${path(tenant)}/destination`, { body: destination });
      if (!isDestination(result)) invalid('destination');
      return result;
    },
    testSubmission: async (tenant, formKey, data) => {
      const result = await call('POST', `${path(tenant)}/test-submission`, { body: { formKey, data } });
      if (result?.status !== 'accepted' || result.validation !== 'pass'
        || typeof result.xactionId !== 'string' || !result.xactionId) invalid('submission');
      return result;
    },
  };
}

export default {
  id: 'aep',
  name: 'Adobe Experience Platform',
  iconUrl: new URL('../../icons/aep.png', import.meta.url).href,
  description: 'Connect this site to AEP and map form submissions to an existing XDM dataset.',
  createApi: createAepApi,
  createMockApi,
  renderConnection,
  renderDestination,
};
