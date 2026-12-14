import assert from 'assert';
import sinon from 'sinon';
import { ApiError } from '../../../tools/form-connections/api.js';
import googleSheets, { createGoogleSheetsApi } from '../../../tools/form-connections/connectors/google-sheet/index.js';
import connectors from '../../../tools/form-connections/connectors/index.js';
import { createMockApi } from '../../../tools/form-connections/connectors/google-sheet/mock.js';
import { connectConnector, FlowError } from '../../../tools/form-connections/connect-flow.js';
import {
  parseTenant, resolveBaseUrl, parseMode, useMock,
} from '../../../tools/form-connections/config.js';
import { renderManage } from '../../../tools/form-connections/manage.js';
import { renderAddConnection } from '../../../tools/form-connections/add-connection.js';
import init from '../../../tools/form-connections/form-connections.js';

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
      assert.strictEqual(resolveBaseUrl('?api=https://evil.test', 'da.live'), 'https://94ye08ajri.execute-api.ap-south-1.amazonaws.com/vega/forms-collector/1.10.2');
      assert.strictEqual(resolveBaseUrl('?api=http://localhost:3001', 'localhost'), 'http://localhost:3001');
    });
    it('uses the configured collector by default unless mock mode is requested', () => {
      const baseUrl = resolveBaseUrl('', 'localhost');
      assert.strictEqual(baseUrl, 'https://94ye08ajri.execute-api.ap-south-1.amazonaws.com/vega/forms-collector/1.10.2');
      assert.strictEqual(useMock('', baseUrl), false);
      assert.strictEqual(useMock('?mock=1', baseUrl), true);
    });
    it('defaults to manage mode', () => {
      assert.strictEqual(parseMode(''), 'manage');
      assert.strictEqual(parseMode('?mode=destination'), 'destination');
    });
  });

  describe('api', () => {
    it('polls the current Google Sheets attempt using encoded tenant path segments', async () => {
      const calls = [];
      const api = createGoogleSheetsApi({
        baseUrl: 'https://x.test/',
        fetchFn: async (url, opts) => {
          calls.push([url, opts]);
          return { ok: true, text: async () => '{"status":"pending"}' };
        },
      });
      assert.deepStrictEqual(await api.getAttempt({ org: 'org/name', site: 'site name' }), { status: 'pending' });
      assert.strictEqual(calls[0][0], 'https://x.test/connections/google-sheet/currentAttempt/org%2Fname/site%20name');
      assert.strictEqual(calls[0][1].method, 'GET');
    });
    it('lists Google Sheets connections using encoded tenant path segments', async () => {
      const calls = [];
      const connections = [{ type: 'google-sheet', status: 'connected', connectedAt: '2026-12-09T05:00:00.000Z' }];
      const api = createGoogleSheetsApi({
        baseUrl: 'https://x.test/',
        fetchFn: async (url, opts) => {
          calls.push([url, opts]);
          return { ok: true, text: async () => JSON.stringify(connections) };
        },
      });
      assert.deepStrictEqual(await api.listConnections({
        org: 'deepprakash345', site: 'g-week-win',
      }), connections);
      assert.strictEqual(calls[0][0], 'https://x.test/connections/google-sheet/deepprakash345/g-week-win');
      assert.strictEqual(calls[0][1].method, 'GET');
      await api.listConnections({ org: 'org/name', site: 'site name' });
      assert.strictEqual(calls[1][0], 'https://x.test/connections/google-sheet/org%2Fname/site%20name');
    });
    it('accepts empty lists and rejects malformed connection responses', async () => {
      for (const data of [[], { connections: [] }, null, [{}]]) {
        const api = createGoogleSheetsApi({
          baseUrl: 'https://x.test',
          fetchFn: async () => ({ ok: true, text: async () => JSON.stringify(data) }),
        });
        if (Array.isArray(data) && !data.length) {
          assert.deepStrictEqual(await api.listConnections(tenant), []);
        } else {
          await assert.rejects(api.listConnections(tenant), /Invalid connections response/);
        }
      }
    });
    it('starts with only the tenant and accepts an authorization URL without an attempt ID', async () => {
      let request;
      const api = createGoogleSheetsApi({
        baseUrl: 'https://x.test',
        fetchFn: async (url, opts) => {
          request = opts;
          return { ok: true, text: async () => '{"url":"https://accounts.google.com/o/oauth2/v2/auth?state=test"}' };
        },
      });
      assert.deepStrictEqual(await api.startConnection({ ...tenant, name: 'ignored', connectionId: 'ignored' }), {
        url: 'https://accounts.google.com/o/oauth2/v2/auth?state=test',
      });
      assert.deepStrictEqual(JSON.parse(request.body), tenant);
    });
    it('rejects unusable authorization URLs before navigation', async () => {
      for (const url of [undefined, '/relative', 'javascript:alert(1)', 'https://user:pass@accounts.google.com/']) {
        const api = createGoogleSheetsApi({
          baseUrl: 'https://x.test',
          fetchFn: async () => ({ ok: true, text: async () => JSON.stringify({ url }) }),
        });
        await assert.rejects(api.startConnection(tenant), /Invalid Google authorization URL/);
      }
    });
    it('sends bearer and JSON body and maps errors', async () => {
      const calls = [];
      const fetchFn = async (url, opts) => {
        calls.push([url, opts]);
        return { ok: false, status: 403, text: async () => '{"message":"nope"}' };
      };
      const api = createGoogleSheetsApi({ baseUrl: 'https://x.test/', getToken: () => 't', fetchFn });
      await assert.rejects(api.startConnection({ ...tenant, name: 'n' }), (e) => e instanceof ApiError && e.status === 403 && e.message === 'nope');
      assert.strictEqual(calls[0][0], 'https://x.test/connections/google-sheet/start');
      assert.strictEqual(calls[0][1].headers.authorization, 'Bearer t');
    });
    it('reports network failures and preserves plain-text collector errors', async () => {
      const down = createGoogleSheetsApi({ baseUrl: 'https://x.test', fetchFn: async () => { throw new Error('x'); } });
      await assert.rejects(down.listConnections(tenant), { status: 0 });
      const nf = createGoogleSheetsApi({ baseUrl: 'https://x.test', fetchFn: async () => ({ ok: false, status: 404, text: async () => 'No current Google authorization attempt' }) });
      await assert.rejects(nf.getAttempt(tenant), {
        status: 404, message: 'No current Google authorization attempt',
      });
    });
  });

  describe('connect flow', () => {
    it('waits five seconds between current-attempt polls by default', async () => {
      const clock = sinon.useFakeTimers();
      const getAttempt = sinon.stub();
      getAttempt.onFirstCall().resolves({ status: 'pending' });
      getAttempt.onSecondCall().resolves({ status: 'success', connectionId: 'c' });
      try {
        const result = connectConnector({
          api: {
            startConnection: async () => ({ url: 'https://accounts.google.com/' }),
            getAttempt,
          },
          tenant,
          openWindow: fakePopup,
        });
        await clock.tickAsync(0);
        assert.strictEqual(getAttempt.callCount, 1);
        await clock.tickAsync(4999);
        assert.strictEqual(getAttempt.callCount, 1);
        await clock.tickAsync(1);
        assert.strictEqual(getAttempt.callCount, 2);
        assert.strictEqual(await result, 'c');
      } finally {
        clock.restore();
      }
    });
    it('polls by tenant and stops immediately after a consumed success', async () => {
      const popup = fakePopup();
      let polls = 0;
      const api = {
        startConnection: async (t) => {
          assert.deepStrictEqual(t, tenant);
          return { url: 'https://accounts.google.com/' };
        },
        getAttempt: async (t) => {
          assert.deepStrictEqual(t, tenant);
          polls += 1;
          if (polls > 1) throw new ApiError(404, 'Already consumed');
          return { status: 'success', connectionId: 'conn-123' };
        },
      };
      assert.strictEqual(await connectConnector({
        api, tenant, name: 'main', openWindow: () => popup,
      }), 'conn-123');
      assert.strictEqual(polls, 1);
      assert.strictEqual(popup.closed, true);
    });
    it('opens popup synchronously and resolves with connection id', async () => {
      const api = createMockApi();
      const popup = fakePopup();
      const openWindow = sinon.spy(() => popup);
      const p = connectConnector({
        api, tenant, openWindow, intervalMs: 1,
      });
      assert.strictEqual(openWindow.callCount, 1);
      assert.strictEqual(popup.location.href, '', 'navigation waits for start to respond');
      const id = await p;
      assert.ok(id);
      assert.ok(popup.location.href.includes('mock-google'));
      assert.strictEqual((await api.listConnections(tenant)).length, 1);
    });
    it('navigates the popup after start resolves before polling', async () => {
      const popup = fakePopup();
      let resolveStart;
      const started = new Promise((resolve) => { resolveStart = resolve; });
      const api = {
        startConnection: () => started,
        getAttempt: async () => {
          assert.strictEqual(popup.location.href, 'https://accounts.google.com/');
          return { status: 'success', connectionId: 'c' };
        },
      };
      const result = connectConnector({ api, tenant, openWindow: () => popup });
      assert.strictEqual(popup.location.href, '');
      resolveStart({ url: 'https://accounts.google.com/' });
      assert.strictEqual(await result, 'c');
    });
    it('reports denial after pending and closes the popup', async () => {
      const popup = fakePopup();
      let polls = 0;
      const api = {
        startConnection: async () => ({ url: 'https://accounts.google.com/' }),
        getAttempt: async () => {
          polls += 1;
          return polls === 1 ? { status: 'pending' } : { status: 'failed', error: 'Google authorization was denied.' };
        },
      };
      await assert.rejects(connectConnector({
        api, tenant, openWindow: () => popup, intervalMs: 1, attemptLifetimeMinutes: 10,
      }), (e) => e.code === 'rejected' && e.message.includes('Google authorization was denied.') && e.message.includes('10 minutes'));
      assert.strictEqual(popup.closed, true);
    });
    it('explains consumed or expired attempts and status request failures', async () => {
      for (const status of [404, 401, 0]) {
        const popup = fakePopup();
        const api = {
          startConnection: async () => ({ url: 'https://accounts.google.com/' }),
          getAttempt: async () => { throw new ApiError(status, 'Collector error'); },
        };
        await assert.rejects(connectConnector({
          api, tenant, openWindow: () => popup,
        }), (e) => e.code === (status === 404 ? 'missing-attempt' : 'polling')
          && e.message.includes('Collector error') && e.message.includes('window was closed'));
        assert.strictEqual(popup.closed, true);
      }
    });
    it('explains start conflicts and rejects malformed terminal responses', async () => {
      const conflict = {
        startConnection: async () => { throw new ApiError(409, 'An auth request is already in process for this site'); },
      };
      await assert.rejects(connectConnector({
        api: conflict, tenant, openWindow: fakePopup, attemptLifetimeMinutes: 10,
      }), (e) => e.code === 'conflict' && e.message.includes('10 minutes'));
      const invalid = {
        startConnection: async () => ({ url: 'https://accounts.google.com/' }),
        getAttempt: async () => ({ status: 'success' }),
      };
      await assert.rejects(connectConnector({
        api: invalid, tenant, openWindow: fakePopup,
      }), { code: 'invalid-status' });
    });
    it('fails clearly when popup is blocked', async () => {
      await assert.rejects(
        connectConnector({ api: createMockApi(), tenant, name: 'a', openWindow: () => null }),
        (e) => e instanceof FlowError && e.code === 'popup-blocked',
      );
    });
    it('stops when the popup is closed or time runs out', async () => {
      const api = { startConnection: async () => ({ attemptId: 'a', url: 'u' }), getAttempt: async () => ({ status: 'pending' }) };
      const popup = fakePopup();
      popup.closed = true;
      await assert.rejects(connectConnector({
        api, tenant, name: 'a', openWindow: () => popup, intervalMs: 1,
      }), { code: 'closed' });
      await assert.rejects(connectConnector({
        api, tenant, name: 'a', openWindow: fakePopup, intervalMs: 1, timeoutMs: 5,
      }), { code: 'timeout' });
    });
    it('closes popup if the start call fails', async () => {
      const popup = fakePopup();
      const api = { startConnection: async () => { throw new ApiError(403, 'no'); } };
      await assert.rejects(connectConnector({
        api, tenant, name: 'a', openWindow: () => popup,
      }), { status: 403 });
      assert.ok(popup.closed);
    });
  });

  describe('site connection UI', () => {
    const sandbox = sinon.createSandbox();
    afterEach(() => sandbox.restore());

    it('renders the supplied decorative images for Sheets, Drive and AEP cards', async () => {
      const root = document.createElement('div');
      await renderManage({
        root,
        tenant,
        connectors: connectors.map((connector) => ({
          ...connector, api: { listConnections: async () => [] },
        })),
      });
      for (const [id, filename] of [
        ['google-sheet', 'gsheet.png'], ['google-drive', 'gdrive.png'], ['aep', 'aep.png'],
      ]) {
        const icon = root.querySelector(`[data-connector="${id}"] .fc-card-icon`);
        const image = icon.querySelector('img');
        assert.strictEqual(
          image.src,
          new URL(`../../../tools/form-connections/icons/${filename}`, import.meta.url).href,
        );
        assert.strictEqual(image.alt, '');
        assert.strictEqual(icon.getAttribute('aria-hidden'), 'true');
        assert.strictEqual(icon.textContent, '');
      }
    });

    it('renders a site connection without an ID or name and refreshes after reconnect', async () => {
      const clock = sandbox.useFakeTimers();
      const popup = fakePopup();
      sandbox.stub(window, 'open').returns(popup);
      const connection = { type: 'google-sheet', status: 'connected', connectedAt: '2026-12-09T05:00:00.000Z' };
      const api = {
        listConnections: sandbox.stub().resolves([connection]),
        startConnection: sandbox.stub().resolves({ url: 'https://accounts.google.com/' }),
        getAttempt: sandbox.stub().resolves({ status: 'success', connectionId: 'c' }),
      };
      const root = document.createElement('div');
      await renderManage({ root, connectors: [{ ...googleSheets, api }], tenant });
      assert.strictEqual(root.querySelector('input'), null);
      assert.strictEqual(root.querySelector('button').textContent, 'Reconnect Google');
      assert.ok(root.textContent.includes('replaces'));
      assert.strictEqual(root.querySelector('time').dateTime, connection.connectedAt);
      root.querySelector('button').click();
      await clock.tickAsync(0);
      assert.strictEqual(api.startConnection.callCount, 1);
      assert.deepStrictEqual(api.startConnection.firstCall.args, [tenant]);
      assert.strictEqual(api.listConnections.callCount, 2);
      assert.strictEqual(root.querySelectorAll('button').length, 1);
      assert.ok(!root.textContent.includes('Disconnect'));
    });

    it('offers Connect Google for an empty site and surfaces malformed list errors', async () => {
      const root = document.createElement('div');
      await renderManage({
        root, tenant, connectors: [{ ...googleSheets, api: { listConnections: async () => [] } }],
      });
      assert.strictEqual(root.querySelector('button').textContent, 'Connect Google');
      assert.strictEqual(root.querySelector('time'), null);
      assert.ok(!root.textContent.includes('null'));
      await renderManage({
        root,
        tenant,
        connectors: [{
          ...googleSheets,
          api: { listConnections: async () => { throw new ApiError(502, 'Invalid connections response'); } },
        }],
      });
      assert.ok(root.querySelector('[role="alert"]').textContent.includes('Invalid connections response'));
    });

    it('restores the connect button and displays polling failures', async () => {
      const clock = sandbox.useFakeTimers();
      const popup = fakePopup();
      sandbox.stub(window, 'open').returns(popup);
      const onConnected = sandbox.spy();
      const root = renderAddConnection({
        tenant,
        connector: googleSheets,
        onConnected,
        api: {
          startConnection: async () => ({ url: 'https://accounts.google.com/' }),
          getAttempt: async () => { throw new ApiError(404, 'No current Google authorization attempt'); },
        },
      });
      const button = root.querySelector('button');
      button.click();
      assert.strictEqual(button.disabled, true);
      await clock.tickAsync(0);
      assert.strictEqual(button.disabled, false);
      assert.ok(root.textContent.includes('another tab'));
      assert.strictEqual(onConnected.callCount, 0);
    });

    it('restores the connect button after conflicts, popup closure, and timeout', async () => {
      const clock = sandbox.useFakeTimers();
      const openWindow = sandbox.stub(window, 'open');
      for (const failure of ['conflict', 'closed', 'timeout']) {
        const popup = fakePopup();
        popup.closed = failure === 'closed';
        openWindow.returns(popup);
        const root = renderAddConnection({
          tenant,
          connector: googleSheets,
          onConnected: () => assert.fail('Authorization did not complete'),
          api: {
            startConnection: async () => {
              if (failure === 'conflict') throw new ApiError(409, 'An auth request is already in process for this site');
              return { url: 'https://accounts.google.com/' };
            },
            getAttempt: async () => ({ status: 'pending' }),
          },
        });
        const button = root.querySelector('button');
        button.click();
        await clock.tickAsync(failure === 'timeout' ? 305000 : 5000);
        assert.strictEqual(button.disabled, false);
        assert.ok(root.querySelector('[role="status"]').textContent.includes(
          failure === 'conflict' ? 'already in process' : failure === 'closed' ? 'closed before finishing' : 'Timed out',
        ));
        assert.strictEqual(popup.closed, true);
      }
    });

    it('blocks live destination mode without loading the SDK or making network requests', async () => {
      const fetchStub = sandbox.stub(global, 'fetch').rejects(new Error('Unexpected request'));
      const root = document.createElement('div');
      sandbox.stub(global, 'window').value({
        location: new URL('http://localhost:3000/tools/form-connections.html?mode=destination#/o/s'),
      });
      await init(root);
      assert.ok(root.textContent.includes('not supported by this collector'));
      assert.strictEqual(root.querySelector('button'), null);
      assert.strictEqual(fetchStub.callCount, 0);
    });

    it('isolates a connector load error and retries only that card', async () => {
      const clock = sandbox.useFakeTimers();
      const failedApi = { listConnections: sandbox.stub() };
      failedApi.listConnections.onFirstCall().rejects(new Error('CRM unavailable'));
      failedApi.listConnections.onSecondCall().resolves([]);
      const sheetsApi = { listConnections: sandbox.stub().resolves([]) };
      const root = document.createElement('div');
      await renderManage({
        root,
        tenant,
        connectors: [
          { ...googleSheets, api: sheetsApi },
          {
            id: 'crm', name: 'Example CRM', icon: 'CRM', description: 'CRM authorization.', api: failedApi,
          },
        ],
      });
      assert.strictEqual(root.querySelectorAll('article').length, 2);
      assert.strictEqual(root.querySelector('[data-connector="google-sheet"] button').textContent, 'Connect Google');
      const crmCard = root.querySelector('[data-connector="crm"]');
      assert.strictEqual(crmCard.querySelector('[role="alert"]').textContent, 'CRM unavailable');
      crmCard.querySelector('button').click();
      await clock.tickAsync(0);
      assert.strictEqual(crmCard.querySelector('button').textContent, 'Connect Example CRM');
      assert.strictEqual(failedApi.listConnections.callCount, 2);
      assert.strictEqual(sheetsApi.listConnections.callCount, 1);
    });

    it('authorizes a new connector without changing the Google card or using Google routes', async () => {
      const clock = sandbox.useFakeTimers();
      const popup = fakePopup();
      sandbox.stub(window, 'open').returns(popup);
      const sheetsApi = { listConnections: sandbox.stub().resolves([]) };
      const crmApi = {
        listConnections: sandbox.stub().resolves([]),
        startConnection: sandbox.stub().resolves({ url: 'https://auth.example.test/consent' }),
        getAttempt: sandbox.stub().resolves({ status: 'success', connectionId: 'crm-1' }),
      };
      const root = document.createElement('div');
      await renderManage({
        root,
        tenant,
        connectors: [
          { ...googleSheets, api: sheetsApi },
          {
            id: 'crm', name: 'Example CRM', icon: 'CRM', description: 'CRM authorization.', api: crmApi,
          },
        ],
      });
      const googleCard = root.querySelector('[data-connector="google-sheet"]');
      root.querySelector('[data-connector="crm"] button').click();
      await clock.tickAsync(0);
      assert.strictEqual(popup.location.href, 'https://auth.example.test/consent');
      assert.deepStrictEqual(crmApi.startConnection.firstCall.args, [tenant]);
      assert.deepStrictEqual(crmApi.getAttempt.firstCall.args, [tenant]);
      assert.strictEqual(crmApi.listConnections.callCount, 2);
      assert.strictEqual(sheetsApi.listConnections.callCount, 1);
      assert.strictEqual(root.querySelector('[data-connector="google-sheet"]'), googleCard);
      assert.strictEqual(googleCard.querySelector('button').disabled, false);
    });

    it('renders a dozen uniquely labelled cards from connector definitions', async () => {
      const root = document.createElement('div');
      await renderManage({
        root,
        tenant,
        connectors: Array.from({ length: 12 }, (_, index) => ({
          id: `connector-${index}`,
          name: `Connector ${index}`,
          description: 'Example authorization provider.',
          icon: 'C',
          api: { listConnections: async () => [] },
        })),
      });
      const cards = [...root.querySelectorAll('article')];
      assert.strictEqual(cards.length, 12);
      for (const [index, card] of cards.entries()) {
        assert.strictEqual(card.querySelector('h2').textContent, `Connector ${index}`);
        assert.strictEqual(card.querySelector('.fc-card-icon').textContent, 'C');
        assert.strictEqual(card.getAttribute('aria-labelledby'), card.querySelector('h2').id);
        assert.strictEqual(card.querySelector('button').textContent, `Connect Connector ${index}`);
      }
    });

    it('keeps mock-only Google destination mode available through the connector module', async () => {
      const root = document.createElement('div');
      sandbox.stub(global, 'window').value({
        location: new URL('http://localhost:3000/tools/form-connections.html?mock=1&mode=destination#/o/s'),
      });
      await init(root);
      assert.ok(root.textContent.includes('No destination set for this form.'));
      assert.strictEqual(root.querySelector('button').textContent, 'Connect Google');
    });
  });

  describe('mock destinations', () => {
    it('isolates tenants, validates, saves and lists bound forms on disconnect', async () => {
      const api = createMockApi({ autoApproveAfter: 0 });
      const connectionId = await connectConnector({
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
