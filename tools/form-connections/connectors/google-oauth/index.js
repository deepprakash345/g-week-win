import { createClient, ApiError } from '../../api.js';

function validateTenant(tenant) {
  if (!tenant || [tenant.org, tenant.site]
    .some((value) => typeof value !== 'string' || !value.trim())) {
    throw new ApiError(400, 'Required parameters: org and site');
  }
  return tenant;
}

function validateConnections(data, type) {
  if (!Array.isArray(data) || data.length > 1 || data.some((connection) => !connection
    || connection.type !== type || typeof connection.status !== 'string' || !connection.status
    || typeof connection.connectedAt !== 'string'
    || !Number.isFinite(Date.parse(connection.connectedAt)))) {
    throw new ApiError(502, 'Invalid connections response from the collector.');
  }
  return data;
}

function authorizationUrl(data) {
  let url;
  try {
    url = new URL(data?.url);
  } catch {
    throw new ApiError(502, 'Invalid Google authorization URL from the collector.');
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new ApiError(502, 'Invalid Google authorization URL from the collector.');
  }
  return { url: url.href };
}

// eslint-disable-next-line import/prefer-default-export
export function createGoogleOAuthApi(options, type) {
  if (typeof type !== 'string' || !type) throw new TypeError('A Google connector type is required.');
  const call = createClient(options);
  const basePath = `/connections/${type}`;
  const tenantPath = (tenant) => {
    const { org, site } = validateTenant(tenant);
    return `${encodeURIComponent(org)}/${encodeURIComponent(site)}`;
  };

  return {
    listConnections: (tenant) => call('GET', `${basePath}/${tenantPath(tenant)}`)
      .then((data) => validateConnections(data, type)),
    startConnection: async (tenant) => {
      const { org, site } = validateTenant(tenant);
      return authorizationUrl(await call('POST', `${basePath}/start`, { body: { org, site } }));
    },
    getAttempt: (tenant) => call('GET', `${basePath}/currentAttempt/${tenantPath(tenant)}`),
  };
}
