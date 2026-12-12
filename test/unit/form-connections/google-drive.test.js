import assert from 'assert';
import sinon from 'sinon';
import { getByRole } from '@testing-library/dom';
import googleDrive, { createGoogleDriveApi } from '../../../tools/form-connections/connectors/google-drive/index.js';
import googleSheets from '../../../tools/form-connections/connectors/google-sheet/index.js';
import { createMockApi } from '../../../tools/form-connections/connectors/google-drive/mock.js';
import { renderManage } from '../../../tools/form-connections/manage.js';
import init from '../../../tools/form-connections/form-connections.js';

const tenant = { org: 'org/name', site: 'site name' };
const connection = {
  type: 'google-drive', status: 'connected', connectedAt: '2026-12-12T05:00:00.000Z',
};
const consentUrl = 'https://accounts.google.com/o/oauth2/v2/auth?state=drive-test';
const response = (data) => ({ ok: true, text: async () => JSON.stringify(data) });

describe('Google Drive form connections', () => {
  const sandbox = sinon.createSandbox();
  let root;

  beforeEach(() => {
    root = document.createElement('div');
    document.body.append(root);
  });
  afterEach(() => {
    root.remove();
    sandbox.restore();
  });

  it('uses Drive list, start and polling routes with encoded tenants and the SDK bearer', async () => {
    const calls = [];
    const api = createGoogleDriveApi({
      baseUrl: 'https://collector.example/',
      getToken: () => 'test-sdk-token',
      fetchFn: async (url, options) => {
        calls.push({ url, options });
        if (url.endsWith('/start')) return response({ url: consentUrl });
        if (url.includes('/currentAttempt/')) return response({ status: 'pending' });
        return response([connection]);
      },
    });
    assert.deepStrictEqual(await api.listConnections(tenant), [connection]);
    assert.deepStrictEqual(await api.startConnection({ ...tenant, name: 'ignored' }), { url: consentUrl });
    assert.deepStrictEqual(await api.getAttempt(tenant), { status: 'pending' });
    assert.deepStrictEqual(calls.map(({ url }) => url), [
      'https://collector.example/connections/google-drive/org%2Fname/site%20name',
      'https://collector.example/connections/google-drive/start',
      'https://collector.example/connections/google-drive/currentAttempt/org%2Fname/site%20name',
    ]);
    assert.deepStrictEqual(JSON.parse(calls[1].options.body), tenant);
    assert.deepStrictEqual(calls.map(({ options }) => options.method), ['GET', 'POST', 'GET']);
    assert.ok(calls.every(({ options }) => options.headers.authorization === 'Bearer test-sdk-token'));
  });

  it('rejects invalid tenants before making a collector request', async () => {
    const fetchFn = sandbox.spy();
    const api = createGoogleDriveApi({ baseUrl: 'https://collector.example', fetchFn });
    assert.throws(() => api.listConnections({ org: 'o' }), { status: 400 });
    assert.throws(() => api.getAttempt(null), { status: 400 });
    await assert.rejects(api.startConnection({ org: ' ', site: 's' }), { status: 400 });
    assert.strictEqual(fetchFn.callCount, 0);
  });

  it('rejects malformed and Sheets connection responses instead of reporting Drive as connected', async () => {
    for (const data of [
      { connections: [] }, [{ ...connection, type: 'google-sheet' }],
      [{ ...connection, connectedAt: 'invalid' }], [connection, connection],
    ]) {
      const api = createGoogleDriveApi({
        baseUrl: 'https://collector.example',
        fetchFn: async () => response(data),
      });
      await assert.rejects(api.listConnections(tenant), { status: 502 });
    }
  });

  it('rejects unusable consent URLs and preserves plain-text attempt failures', async () => {
    const api = createGoogleDriveApi({
      baseUrl: 'https://collector.example',
      fetchFn: async () => response({ url: 'javascript:alert(1)' }),
    });
    await assert.rejects(api.startConnection(tenant), { status: 502 });
    const missing = createGoogleDriveApi({
      baseUrl: 'https://collector.example',
      fetchFn: async () => ({
        ok: false, status: 404, text: async () => 'No current Google authorization attempt',
      }),
    });
    await assert.rejects(missing.getAttempt(tenant), {
      status: 404, message: 'No current Google authorization attempt',
    });
  });

  it('connects Drive through the shared popup flow and refreshes only its card', async () => {
    const clock = sandbox.useFakeTimers();
    const popup = { closed: false, location: { href: '' }, close() { this.closed = true; } };
    const open = sandbox.stub(window, 'open').returns(popup);
    let polls = 0;
    const api = createGoogleDriveApi({
      baseUrl: 'https://collector.example',
      fetchFn: async (url) => {
        if (url.endsWith('/start')) return response({ url: consentUrl });
        if (url.includes('/currentAttempt/')) {
          polls += 1;
          return response(polls === 1 ? { status: 'pending' }
            : { status: 'success', connectionId: 'test-drive-connection' });
        }
        return response(polls >= 2 ? [connection] : []);
      },
    });
    const sheetsApi = { listConnections: sandbox.stub().resolves([]) };
    await renderManage({
      root, tenant,
      connectors: [{ ...googleSheets, api: sheetsApi }, { ...googleDrive, api }],
    });
    getByRole(root, 'button', { name: 'Connect Google Drive' }).click();
    assert.strictEqual(open.callCount, 1);
    await clock.tickAsync(0);
    assert.strictEqual(popup.location.href, consentUrl);
    await clock.tickAsync(5000);
    assert.ok(getByRole(root, 'button', { name: 'Reconnect Google Drive' }));
    assert.ok(getByRole(root, 'button', { name: 'Connect Google', exact: true }));
    assert.strictEqual(sheetsApi.listConnections.callCount, 1);
    assert.strictEqual(polls, 2);
    assert.strictEqual(popup.closed, true);
  });

  it('keeps mock tenants isolated, rejects concurrent attempts and consumes successful polling once', async () => {
    const api = createMockApi();
    await api.startConnection(tenant);
    await assert.rejects(api.startConnection(tenant), { status: 409 });
    assert.deepStrictEqual(await api.getAttempt(tenant), { status: 'pending' });
    const first = await api.getAttempt(tenant);
    assert.strictEqual(first.status, 'success');
    await assert.rejects(api.getAttempt(tenant), { status: 404 });
    const [saved] = await api.listConnections(tenant);
    assert.strictEqual(saved.type, 'google-drive');
    assert.strictEqual(saved.status, 'connected');
    assert.deepStrictEqual(await api.listConnections({ ...tenant, site: 'other' }), []);
    await api.startConnection(tenant);
    await api.getAttempt(tenant);
    const replacement = await api.getAttempt(tenant);
    assert.notStrictEqual(replacement.connectionId, first.connectionId);
    assert.strictEqual((await api.listConnections(tenant)).length, 1);
  });

  it('does not create a mock connection after an attempt expires', async () => {
    const clock = sandbox.useFakeTimers({ toFake: ['Date'] });
    const api = createMockApi();
    await api.startConnection(tenant);
    clock.setSystemTime(Date.now() + 10 * 60 * 1000);
    await assert.rejects(api.getAttempt(tenant), { status: 404 });
    assert.deepStrictEqual(await api.listConnections(tenant), []);
  });

  it('shows Drive alongside Sheets and AEP in the app and gates unsupported Drive destinations', async () => {
    sandbox.stub(global, 'window').value({
      location: new URL('http://localhost:3000/tools/form-connections.html?mock=1#/o/s'),
    });
    await init(root);
    assert.strictEqual(root.querySelectorAll('article').length, 3);
    assert.ok(getByRole(root, 'button', { name: 'Connect Google Drive' }));
    window.location = new URL('http://localhost:3000/tools/form-connections.html?mode=destination&connector=google-drive#/o/s');
    await init(root);
    assert.ok(root.textContent.includes('not supported by this collector'));
  });
});
