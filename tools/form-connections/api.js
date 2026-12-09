/*
 * Client for the collector service's connection/destination API.
 * All network calls to the backend go through this module. The contract is the
 * working assumption from the plan and must be reconciled with the collector owner.
 */

export class ApiError extends Error {
  constructor(status, message, body) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

function qs(params) {
  return new URLSearchParams(params).toString();
}

export function createApi({ baseUrl, getToken, fetchFn = (...a) => fetch(...a) }) {
  const base = (baseUrl || '').replace(/\/+$/, '');

  async function call(method, path, { query, body } = {}) {
    const url = `${base}${path}${query ? `?${qs(query)}` : ''}`;
    const headers = { accept: 'application/json' };
    const token = await getToken?.();
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    let resp;
    try {
      resp = await fetchFn(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      throw new ApiError(0, 'Could not reach the connections service.');
    }
    let data = null;
    const text = await resp.text();
    if (text) {
      try { data = JSON.parse(text); } catch (e) { data = { message: text }; }
    }
    if (!resp.ok) {
      throw new ApiError(resp.status, data?.message || `Request failed (${resp.status}).`, data);
    }
    return data;
  }

  return {
    listConnections: ({ org, site }) => call('GET', `/connections/google-sheet/${encodeURIComponent(org)}/${encodeURIComponent(site)}`)
      .then((d) => d?.connections || []),
    startGoogle: ({
      org, site, name, connectionId,
    }) => call('POST', '/connections/google-sheet/start', {
      body: {
        org, site, name, connectionId,
      },
    }),
    getAttempt: (attemptId) => call('GET', `/connections/attempts/${encodeURIComponent(attemptId)}`),
    disconnect: ({ org, site, connectionId }) => call('POST', `/connections/${encodeURIComponent(connectionId)}/disconnect`, { body: { org, site } }),
    validateTarget: ({
      org, site, connectionId, spreadsheet,
    }) => call('POST', `/connections/${encodeURIComponent(connectionId)}/targets/validate`, { body: { org, site, spreadsheet } }),
    getDestination: ({ org, site, formKey }) => call('GET', '/destinations', { query: { org, site, formKey } })
      .then((d) => d?.destination || null)
      .catch((e) => {
        if (e.status === 404) return null;
        throw e;
      }),
    saveDestination: (dest) => call('PUT', '/destinations', { body: dest }),
    deleteDestination: ({ org, site, formKey }) => call('DELETE', '/destinations', { query: { org, site, formKey } }),
  };
}
