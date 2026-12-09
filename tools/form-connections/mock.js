/* In-memory mock mirroring the api.js interface, for development and tests. */
import { ApiError } from './api.js';

// eslint-disable-next-line import/prefer-default-export
export function createMockApi({ delay = 0, autoApproveAfter = 1 } = {}) {
  const connections = [];
  const attempts = new Map();
  const destinations = new Map();
  let seq = 0;
  const wait = () => new Promise((r) => { setTimeout(r, delay); });
  const key = ({ org, site }) => `${org}/${site}`;
  const dkey = (d) => `${key(d)}|${d.formKey}`;
  const find = (d, id) => {
    const c = connections.find((x) => x.id === id && x.tenant === key(d));
    if (!c) throw new ApiError(404, 'Connection not found.');
    return c;
  };
  const pub = ({ tenant, ...rest }) => rest;

  return {
    async listConnections(t) {
      await wait();
      return connections.filter((c) => c.tenant === key(t)).map(pub);
    },
    async startGoogle(t) {
      await wait();
      if (!t.org || !t.site) throw new ApiError(400, 'Required parameters: org and site');
      seq += 1;
      const id = `att-${seq}`;
      attempts.set(key(t), { ...t, polls: 0 });
      return { attemptId: id, url: `about:blank#mock-google-consent-${id}` };
    },
    async getAttempt(t) {
      await wait();
      const a = attempts.get(key(t));
      if (!a) throw new ApiError(404, 'Attempt not found.');
      a.polls += 1;
      if (a.polls <= autoApproveAfter) return { status: 'pending' };
      if (!a.done) {
        a.done = true;
        const existing = a.connectionId && connections.find((c) => c.id === a.connectionId);
        if (existing) {
          existing.status = 'connected';
        } else {
          seq += 1;
          a.connectionId = `conn-${seq}`;
          connections.push({
            id: a.connectionId,
            tenant: key(a),
            name: a.name || 'Google Sheets',
            provider: 'google-sheets',
            status: 'connected',
            scopes: ['https://www.googleapis.com/auth/spreadsheets'],
          });
        }
      }
      return { status: 'success', connectionId: a.connectionId };
    },
    async disconnect(d) {
      await wait();
      const c = find(d, d.connectionId);
      c.status = 'disconnected';
      const boundForms = [...destinations.values()]
        .filter((x) => x.connectionId === c.id).map((x) => x.formKey);
      return { boundForms };
    },
    async validateTarget(d) {
      await wait();
      const c = find(d, d.connectionId);
      if (c.status !== 'connected') throw new ApiError(409, 'Connection is not connected.');
      const m = /\/d\/([\w-]+)/.exec(d.spreadsheet) || /^([\w-]{10,})$/.exec(d.spreadsheet);
      if (!m) throw new ApiError(400, 'Not a valid spreadsheet URL or ID.');
      return {
        spreadsheetId: m[1], title: 'Mock spreadsheet', tabs: ['Sheet1', 'Responses'], editable: true,
      };
    },
    async getDestination(d) {
      await wait();
      return destinations.get(dkey(d)) || null;
    },
    async saveDestination(d) {
      await wait();
      find(d, d.connectionId);
      destinations.set(dkey(d), d);
      return d;
    },
    async deleteDestination(d) {
      await wait();
      destinations.delete(dkey(d));
      return {};
    },
  };
}
