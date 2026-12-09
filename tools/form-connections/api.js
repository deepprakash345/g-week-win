/*
 * Client for the collector service's site-level Google connection API.
 * All network calls to the backend go through this module.
 */

export class ApiError extends Error {
  constructor(status, message, body) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

export function createApi({ baseUrl, getToken, fetchFn = (...a) => fetch(...a) }) {
  const base = (baseUrl || '').replace(/\/+$/, '');

  async function call(method, path, { body } = {}) {
    const url = `${base}${path}`;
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
      .then((data) => {
        if (!Array.isArray(data) || data.length > 1 || data.some((c) => !c
          || c.type !== 'google-sheet' || typeof c.status !== 'string' || !c.status
          || typeof c.connectedAt !== 'string' || !Number.isFinite(Date.parse(c.connectedAt)))) {
          throw new ApiError(502, 'Invalid connections response from the collector.');
        }
        return data;
      }),
    startGoogle: async ({ org, site }) => {
      const data = await call('POST', '/connections/google-sheet/start', { body: { org, site } });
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
    getAttempt: ({ org, site }) => call('GET', `/connections/google-sheet/currentAttempt/${encodeURIComponent(org)}/${encodeURIComponent(site)}`),
  };
}
