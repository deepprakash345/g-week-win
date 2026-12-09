/*
 * Shared authenticated collector transport. Connector modules own API contracts.
 */

export class ApiError extends Error {
  constructor(status, message, body) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

export function createClient({ baseUrl, getToken, fetchFn = (...a) => fetch(...a) }) {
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

  return call;
}
