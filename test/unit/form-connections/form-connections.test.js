import assert from 'assert';
import { createApi, ApiError } from '../../../tools/form-connections/api.js';
import { createMockApi } from '../../../tools/form-connections/mock.js';
import { connectGoogle, FlowError } from '../../../tools/form-connections/connect-flow.js';
import {
  parseTenant, resolveBaseUrl, parseMode, useMock,
} from '../../../tools/form-connections/config.js';

const tenant = { org: 'o', site: 's' };
const fakePopup = () => ({
  closed: false,
  location: { href: '' },
  close() { this.closed = true; },
});

describe('form-connections', () => {
  describe('config', () => {
    it('parses tenant from hash and rejects incomplete ones', () => {
      assert.deepStrictEqual(parseTenant('#/org/site'), { org: 'org', site: 'site' });
      assert.strictEqual(parseTenant('#/org'), null);
      assert.strictEqual(parseTenant(''), null);
    });
    it('ignores ?api= override outside localhost', () => {
      assert.strictEqual(resolveBaseUrl('?api=https://evil.test', 'da.live'), 'https://9b7b-103-43-112-97.ngrok-free.app');
      assert.strictEqual(resolveBaseUrl('?api=http://localhost:3001', 'localhost'), 'http://localhost:3001');
    });
    it('uses the configured collector by default unless mock mode is requested', () => {
      const baseUrl = resolveBaseUrl('', 'localhost');
      assert.strictEqual(baseUrl, 'https://9b7b-103-43-112-97.ngrok-free.app');
      assert.strictEqual(useMock('', baseUrl), false);
      assert.strictEqual(useMock('?mock=1', baseUrl), true);
    });
    it('defaults to manage mode', () => {
      assert.strictEqual(parseMode(''), 'manage');
      assert.strictEqual(parseMode('?mode=destination'), 'destination');
    });
  });

  describe('api', () => {
    it('lists Google Sheets connections using encoded tenant path segments', async () => {
      const calls = [];
      const connections = [{ id: 'c', name: 'Sheets', status: 'connected' }];
      const api = createApi({
        baseUrl: 'https://x.test/',
        fetchFn: async (url, opts) => {
          calls.push([url, opts]);
          return { ok: true, text: async () => JSON.stringify({ connections }) };
        },
      });
      assert.deepStrictEqual(await api.listConnections({
        org: 'deepprakash345', site: 'g-week-win',
      }), connections);
      assert.strictEqual(calls[0][0], 'https://x.test/connections/deepprakash345/g-week-win/google-sheet');
      assert.strictEqual(calls[0][1].method, 'GET');
      await api.listConnections({ org: 'org/name', site: 'site name' });
      assert.strictEqual(calls[1][0], 'https://x.test/connections/org%2Fname/site%20name/google-sheet');
    });
    it('sends bearer and JSON body and maps errors', async () => {
      const calls = [];
      const fetchFn = async (url, opts) => {
        calls.push([url, opts]);
        return { ok: false, status: 403, text: async () => '{"message":"nope"}' };
      };
      const api = createApi({ baseUrl: 'https://x.test/', getToken: () => 't', fetchFn });
      await assert.rejects(api.startGoogle({ ...tenant, name: 'n' }), (e) => e instanceof ApiError && e.status === 403 && e.message === 'nope');
      assert.strictEqual(calls[0][0], 'https://x.test/connections/google-sheet/start');
      assert.strictEqual(calls[0][1].headers.authorization, 'Bearer t');
    });
    it('reports network failure and treats missing destination as null', async () => {
      const down = createApi({ baseUrl: 'https://x.test', fetchFn: async () => { throw new Error('x'); } });
      await assert.rejects(down.listConnections(tenant), { status: 0 });
      const nf = createApi({ baseUrl: 'https://x.test', fetchFn: async () => ({ ok: false, status: 404, text: async () => '' }) });
      assert.strictEqual(await nf.getDestination({ ...tenant, formKey: '/f' }), null);
    });
  });

  describe('connect flow', () => {
    it('opens popup synchronously and resolves with connection id', async () => {
      const api = createMockApi();
      const popup = fakePopup();
      const p = connectGoogle({
        api, tenant, name: 'main', openWindow: () => popup, intervalMs: 1,
      });
      assert.ok(popup, 'popup opened before any await');
      const id = await p;
      assert.ok(id);
      assert.ok(popup.location.href.includes('mock-google'));
      assert.strictEqual((await api.listConnections(tenant)).length, 1);
    });
    it('fails clearly when popup is blocked', async () => {
      await assert.rejects(
        connectGoogle({ api: createMockApi(), tenant, name: 'a', openWindow: () => null }),
        (e) => e instanceof FlowError && e.code === 'popup-blocked',
      );
    });
    it('stops when the popup is closed or time runs out', async () => {
      const api = { startGoogle: async () => ({ attemptId: 'a', url: 'u' }), getAttempt: async () => ({ status: 'pending' }) };
      const popup = fakePopup();
      popup.closed = true;
      await assert.rejects(connectGoogle({
        api, tenant, name: 'a', openWindow: () => popup, intervalMs: 1,
      }), { code: 'closed' });
      await assert.rejects(connectGoogle({
        api, tenant, name: 'a', openWindow: fakePopup, intervalMs: 1, timeoutMs: 5,
      }), { code: 'timeout' });
    });
    it('closes popup if the start call fails', async () => {
      const popup = fakePopup();
      const api = { startGoogle: async () => { throw new ApiError(403, 'no'); } };
      await assert.rejects(connectGoogle({
        api, tenant, name: 'a', openWindow: () => popup,
      }), { status: 403 });
      assert.ok(popup.closed);
    });
  });

  describe('mock destinations', () => {
    it('isolates tenants, validates, saves and lists bound forms on disconnect', async () => {
      const api = createMockApi({ autoApproveAfter: 0 });
      const connectionId = await connectGoogle({
        api, tenant, name: 'c', openWindow: fakePopup, intervalMs: 1,
      });
      assert.deepStrictEqual(await api.listConnections({ org: 'o', site: 'other' }), []);
      const v = await api.validateTarget({ ...tenant, connectionId, spreadsheet: 'https://docs.google.com/spreadsheets/d/abc123XYZ/edit' });
      assert.strictEqual(v.spreadsheetId, 'abc123XYZ');
      await api.saveDestination({
        ...tenant, formKey: '/f', connectionId, spreadsheetId: v.spreadsheetId, tab: 'Sheet1',
      });
      assert.strictEqual((await api.getDestination({ ...tenant, formKey: '/f' })).tab, 'Sheet1');
      await assert.rejects(api.saveDestination({
        org: 'o', site: 'other', formKey: '/f', connectionId,
      }), { status: 404 });
      assert.deepStrictEqual((await api.disconnect({ ...tenant, connectionId })).boundForms, ['/f']);
    });
  });
});
