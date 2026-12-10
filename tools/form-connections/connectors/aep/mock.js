import { ApiError } from '../../api.js';

const sites = new Map();
let sequence = 0;
const schemaId = 'https://ns.adobe.com/demo/schemas/contact';
const fields = [
  { path: '/person/name/firstName', type: 'string', required: false },
  {
    path: '/personalEmail/address', type: 'string', required: true, identity: true, namespace: 'Email',
  },
  { path: '/_demo/consent', type: 'boolean', required: false },
  { path: '/_demo/age', type: 'integer', required: false },
];

function state(tenant) {
  const key = JSON.stringify([tenant.org, tenant.site]);
  if (!sites.has(key)) sites.set(key, { connection: null, destinations: new Map() });
  return sites.get(key);
}

function connected(tenant) {
  const site = state(tenant);
  if (!site.connection) throw new ApiError(409, 'Connect AEP first.');
  return site;
}

function copy(value) {
  return JSON.parse(JSON.stringify(value));
}

// eslint-disable-next-line import/prefer-default-export
export function createMockApi() {
  return {
    listConnections: async (tenant) => (
      state(tenant).connection ? [copy(state(tenant).connection)] : []
    ),
    connect: async (tenant, credentials) => {
      if (['imsOrgId', 'clientId', 'clientSecret', 'scopes', 'sandboxName']
        .some((key) => typeof credentials[key] !== 'string' || !credentials[key].trim())) {
        throw new ApiError(400, 'Complete all credential fields.');
      }
      if (credentials.clientSecret === 'invalid') throw new ApiError(422, 'IMS rejected these demo credentials.');
      sequence += 1;
      const now = new Date().toISOString();
      state(tenant).connection = {
        type: 'aep',
        status: 'connected',
        connectedAt: now,
        lastValidatedAt: now,
        imsOrgId: credentials.imsOrgId,
        sandboxName: credentials.sandboxName,
        revision: `mock-aep-${sequence}`,
      };
      return copy(state(tenant).connection);
    },
    listSchemas: async (tenant) => {
      connected(tenant);
      return { items: [{ id: schemaId, title: 'Demo contact profile', version: '1.0' }], nextCursor: null };
    },
    getSchema: async (tenant, id) => {
      connected(tenant);
      if (id !== schemaId) throw new ApiError(404, 'Schema not found.');
      return {
        id, title: 'Demo contact profile', version: '1.0', fields: copy(fields),
      };
    },
    listDatasets: async (tenant, id) => {
      connected(tenant);
      return { items: id === schemaId ? [{ id: 'demo-dataset', name: 'Demo contacts' }] : [], nextCursor: null };
    },
    listFlows: async (tenant, id) => {
      connected(tenant);
      return {
        items: id === 'demo-dataset' ? [{
          id: 'demo-flow', name: 'Authenticated demo XDM flow', inletUrl: 'https://dcs.adobedc.net/collection/demo',
        }] : [],
        nextCursor: null,
      };
    },
    getDestination: async (tenant, formKey) => {
      const destination = state(tenant).destinations.get(formKey);
      if (!destination) throw new ApiError(404, 'Destination not found.');
      return copy(destination);
    },
    saveDestination: async (tenant, destination) => {
      const site = connected(tenant);
      if (destination.revision !== site.connection.revision) throw new ApiError(409, 'Connection changed. Save again.');
      if (!destination.formKey.startsWith('/') || destination.schemaId !== schemaId
        || destination.datasetId !== 'demo-dataset' || destination.flowId !== 'demo-flow') {
        throw new ApiError(400, 'Select a valid demo destination.');
      }
      if (!destination.mapping?.some((entry) => entry.target === '/personalEmail/address')) {
        throw new ApiError(400, 'Map the required email identity field.');
      }
      const saved = { ...copy(destination), inletUrl: 'https://dcs.adobedc.net/collection/demo' };
      site.destinations.set(saved.formKey, saved);
      return copy(saved);
    },
    testSubmission: async (tenant, formKey, data) => {
      const site = connected(tenant);
      const destination = site.destinations.get(formKey);
      if (!destination) throw new ApiError(404, 'Save the destination first.');
      if (destination.revision !== site.connection.revision) throw new ApiError(409, 'Connection changed. Save again.');
      const identity = destination.mapping.find((entry) => entry.target === '/personalEmail/address');
      if (!data[identity.source]) throw new ApiError(422, 'Missing the email identity value.');
      sequence += 1;
      return { status: 'accepted', xactionId: `mock-transaction-${sequence}`, validation: 'pass' };
    },
  };
}
