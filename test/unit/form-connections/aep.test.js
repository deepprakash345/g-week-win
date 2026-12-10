import assert from 'assert';
import sinon from 'sinon';
import { getByLabelText, getByRole } from '@testing-library/dom';
import aep, { createAepApi } from '../../../tools/form-connections/connectors/aep/index.js';
import { createMockApi } from '../../../tools/form-connections/connectors/aep/mock.js';
import { renderConnection } from '../../../tools/form-connections/connectors/aep/connection.js';
import { renderDestination } from '../../../tools/form-connections/connectors/aep/destination.js';
import { renderManage } from '../../../tools/form-connections/manage.js';
import { ApiError } from '../../../tools/form-connections/api.js';
import init from '../../../tools/form-connections/form-connections.js';

const credentials = {
  imsOrgId: 'demo@AdobeOrg',
  clientId: 'test-client',
  clientSecret: 'test-secret',
  sandboxName: 'demo',
};
const connection = {
  type: 'aep',
  status: 'connected',
  connectedAt: '2026-12-09T10:00:00.000Z',
  lastValidatedAt: '2026-12-09T10:00:00.000Z',
  imsOrgId: credentials.imsOrgId,
  sandboxName: credentials.sandboxName,
  revision: 'revision-one',
};
const schemaId = 'https://ns.adobe.com/demo/schemas/contact';
const destination = {
  formKey: '/contact',
  revision: connection.revision,
  schemaId,
  datasetId: 'demo-dataset',
  flowId: 'demo-flow',
  inletUrl: 'https://dcs.adobedc.net/collection/demo',
  mapping: [{ source: 'email', target: '/personalEmail/address', type: 'string' }],
};
const response = (data) => ({ ok: true, text: async () => JSON.stringify(data) });
const change = (node) => node.dispatchEvent(new window.Event('change', { bubbles: true }));
const submit = (form) => form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));

describe('AEP form connections', () => {
  const sandbox = sinon.createSandbox();
  let root;
  let tenant;
  let site = 0;
  beforeEach(() => {
    site += 1;
    tenant = { org: 'aep-demo', site: `site-${site}` };
    root = document.createElement('div');
    document.body.append(root);
  });
  afterEach(() => {
    root.remove();
    sandbox.restore();
  });

  it('uses tenant-scoped routes, encoded discovery filters and a memory-only management token', async () => {
    const calls = [];
    const api = createAepApi({
      baseUrl: 'https://collector.example/',
      getToken: () => 'sdk-token',
      fetchFn: async (url, opts) => {
        calls.push({ url, opts });
        if (url.endsWith('/connect')) return response(connection);
        if (url.includes('/schema?')) return response({ id: schemaId, fields: [] });
        if (url.includes('/schemas?')) return response({ items: [{ id: schemaId }], nextCursor: null });
        return response([connection]);
      },
    });
    const encodedTenant = { org: 'org/name', site: 'site name' };
    await api.listConnections(encodedTenant);
    assert.strictEqual(calls[0].opts.headers.authorization, 'Bearer sdk-token');
    api.setManagementToken(' demo-management-token ');
    await api.connect(encodedTenant, credentials);
    assert.strictEqual(calls[1].url, 'https://collector.example/connections/aep/org%2Fname/site%20name/connect');
    assert.strictEqual(calls[1].opts.headers.authorization, 'Bearer demo-management-token');
    assert.deepStrictEqual(JSON.parse(calls[1].opts.body), credentials);
    await api.getSchema(encodedTenant, schemaId);
    assert.strictEqual(new URL(calls[2].url).searchParams.get('schemaId'), schemaId);
    await api.listSchemas(encodedTenant, 'next-page');
    assert.strictEqual(new URL(calls[3].url).searchParams.get('cursor'), 'next-page');
    assert.ok(calls.every(({ url }) => !url.includes('test-secret') && !url.includes('demo-management-token')));
  });

  it('rejects malformed success bodies instead of showing an empty or connected state', async () => {
    for (const [operation, body] of [
      ['listConnections', {}], ['listConnections', [{}]], ['connect', { status: 'connected' }],
      ['listSchemas', { items: [{}], nextCursor: null }],
      ['getSchema', { id: schemaId, fields: [{ path: '/bad', type: 'array' }] }],
      ['saveDestination', { formKey: '/contact' }],
      ['testSubmission', { status: 'accepted', validation: 'fail', xactionId: 'x' }],
    ]) {
      const api = createAepApi({
        baseUrl: 'https://collector.example',
        fetchFn: async () => response(body),
      });
      await assert.rejects(api[operation](tenant, credentials), { status: 502 });
    }
  });

  it('preserves explicit collector errors and the destination contract', async () => {
    let request;
    const api = createAepApi({
      baseUrl: 'https://collector.example',
      fetchFn: async (url, opts) => {
        request = { url, opts };
        return response(destination);
      },
    });
    assert.deepStrictEqual(await api.saveDestination(tenant, destination), destination);
    assert.strictEqual(request.opts.method, 'PUT');
    assert.deepStrictEqual(JSON.parse(request.opts.body), destination);
    const denied = createAepApi({
      baseUrl: 'https://collector.example',
      fetchFn: async () => ({
        ok: false, status: 422, text: async () => '{"message":"IMS rejected scopes","code":"aep_credentials"}',
      }),
    });
    await assert.rejects(denied.connect(tenant, credentials), {
      status: 422, message: 'IMS rejected scopes',
    });
  });

  it('connects inline without opening a popup and clears the client secret', async () => {
    const clock = sandbox.useFakeTimers();
    const popup = sandbox.stub(window, 'open');
    let submitted;
    const api = {
      connect: sandbox.stub().callsFake(async (target, value) => {
        assert.deepStrictEqual(target, tenant);
        submitted = { ...value };
        return connection;
      }),
    };
    const onConnected = sandbox.stub().resolves();
    root.append(renderConnection({ api, tenant, onConnected }));
    getByRole(root, 'button', { name: 'Connect AEP' }).click();
    const form = root.querySelector('form');
    assert.strictEqual(form.elements.namedItem('scopes'), null);
    Object.entries(credentials).forEach(([key, value]) => { form.elements.namedItem(key).value = value; });
    submit(form);
    assert.strictEqual(getByRole(root, 'button', { name: 'Validate and save' }).disabled, true);
    await clock.tickAsync(0);
    assert.deepStrictEqual(submitted, credentials);
    assert.strictEqual(form.elements.namedItem('clientSecret').value, '');
    assert.strictEqual(onConnected.callCount, 1);
    assert.strictEqual(popup.callCount, 0);
  });

  it('keeps credential errors actionable and clears secrets after rejection or cancellation', async () => {
    const clock = sandbox.useFakeTimers();
    root.append(renderConnection({
      api: { connect: async () => { throw new ApiError(422, 'Invalid AEP scopes.'); } },
      tenant,
      onConnected: () => assert.fail('Must not connect'),
    }));
    getByRole(root, 'button', { name: 'Connect AEP' }).click();
    const form = root.querySelector('form');
    Object.entries(credentials).forEach(([key, value]) => { form.elements.namedItem(key).value = value; });
    submit(form);
    await clock.tickAsync(0);
    assert.ok(root.textContent.includes('Invalid AEP scopes.'));
    assert.strictEqual(form.elements.namedItem('clientSecret').value, '');
    assert.strictEqual(getByRole(root, 'button', { name: 'Validate and save' }).disabled, false);
    form.elements.namedItem('clientSecret').value = 'another-test-secret';
    getByRole(root, 'button', { name: 'Cancel' }).click();
    assert.strictEqual(form.hidden, true);
    assert.strictEqual(form.elements.namedItem('clientSecret').value, '');
  });

  it('allows unlocking the collector even when initial connection loading is unauthorized', async () => {
    const clock = sandbox.useFakeTimers();
    const api = {
      listConnections: sandbox.stub().rejects(new ApiError(401, 'Management token required')),
      setManagementToken: sandbox.spy(),
    };
    await renderManage({ root, tenant, connectors: [{ ...aep, api }] });
    const input = getByLabelText(root, 'Collector management token');
    input.value = 'demo-management-token';
    api.listConnections.resolves([]);
    getByRole(root, 'button', { name: 'Unlock collector', hidden: true }).click();
    await clock.tickAsync(0);
    assert.deepStrictEqual(api.setManagementToken.firstCall.args, ['demo-management-token']);
    assert.strictEqual(input.value, '');
    assert.strictEqual(api.listConnections.callCount, 2);
    assert.ok(root.textContent.includes('Connect AEP'));
  });

  it('isolates AEP loading failures without changing the Google-style connector', async () => {
    const sheets = {
      id: 'google-sheet', name: 'Google Sheets', authName: 'Google', icon: 'GS',
      api: { listConnections: sandbox.stub().resolves([]) },
    };
    await renderManage({
      root,
      tenant,
      connectors: [
        sheets,
        { ...aep, api: { listConnections: async () => { throw new ApiError(503, 'AEP is not configured.'); } } },
      ],
    });
    assert.strictEqual(root.querySelectorAll('article').length, 2);
    assert.strictEqual(root.querySelector('[data-connector="google-sheet"] button').textContent, 'Connect Google');
    assert.ok(root.querySelector('[data-connector="aep"]').textContent.includes('AEP is not configured.'));
  });

  it('keeps mock connections tenant-isolated and invalidates destinations on replacement', async () => {
    const api = createMockApi();
    const first = await api.connect(tenant, credentials);
    await api.saveDestination(tenant, { ...destination, revision: first.revision });
    assert.deepStrictEqual(await api.listConnections({ ...tenant, site: 'unrelated' }), []);
    assert.ok(!JSON.stringify(await api.listConnections(tenant)).includes(credentials.clientSecret));
    await assert.rejects(api.connect(tenant, { ...credentials, clientSecret: 'invalid' }), { status: 422 });
    assert.strictEqual((await api.listConnections(tenant))[0].revision, first.revision);
    await api.connect(tenant, credentials);
    await assert.rejects(api.testSubmission(tenant, '/contact', { email: 'demo@example.com' }), { status: 409 });
    await assert.rejects(api.getDestination({ ...tenant, site: 'unrelated' }, '/contact'), { status: 404 });
  });

  it('configures a destination and requires explicit confirmation before a real synthetic write', async () => {
    const clock = sandbox.useFakeTimers();
    const api = createMockApi();
    await api.connect(tenant, credentials);
    const testSubmission = sandbox.spy(api, 'testSubmission');
    await renderDestination({ root, api, tenant });
    getByLabelText(root, 'Form action path').value = '/contact';
    const schema = getByLabelText(root, 'XDM schema');
    schema.value = schemaId;
    change(schema);
    await clock.tickAsync(0);
    const dataset = getByLabelText(root, 'Dataset');
    dataset.value = 'demo-dataset';
    change(dataset);
    await clock.tickAsync(0);
    const flow = getByLabelText(root, 'Dataflow');
    flow.value = 'demo-flow';
    change(flow);
    getByLabelText(root, 'Form field key').value = 'email';
    getByLabelText(root, 'XDM property').value = '/personalEmail/address';
    submit(root.querySelector('form'));
    await clock.tickAsync(0);
    assert.ok(root.textContent.includes('Destination saved.'));
    assert.strictEqual((await api.getDestination(tenant, '/contact')).mapping[0].source, 'email');
    const testButton = getByRole(root, 'button', { name: 'Send synthetic test submission' });
    testButton.click();
    await clock.tickAsync(0);
    assert.strictEqual(testSubmission.callCount, 0);
    getByLabelText(root, 'I understand this writes synthetic data to AEP.').checked = true;
    testButton.click();
    await clock.tickAsync(0);
    assert.strictEqual(testSubmission.callCount, 1);
    assert.ok(root.textContent.includes('Accepted by AEP.'));
    assert.strictEqual(testSubmission.firstCall.args[2].email, 'aep-demo@example.com');
    getByLabelText(root, 'Form action path').dispatchEvent(new window.Event('input'));
    assert.strictEqual(testButton.disabled, true);
  });

  it('loads saved mappings and disables testing when the connection revision has changed', async () => {
    const api = createMockApi();
    const first = await api.connect(tenant, credentials);
    await api.saveDestination(tenant, { ...destination, revision: first.revision });
    await renderDestination({ root, api, tenant, formKey: '/contact' });
    assert.strictEqual(getByLabelText(root, 'Form field key').value, 'email');
    assert.ok(getByLabelText(root, 'Synthetic test values').value.includes('aep-demo@example.com'));
    assert.strictEqual(getByRole(root, 'button', { name: 'Send synthetic test submission' }).disabled, false);
    await api.connect(tenant, credentials);
    await renderDestination({ root, api, tenant, formKey: '/contact' });
    assert.ok(root.textContent.includes('connection changed'));
    assert.strictEqual(getByRole(root, 'button', { name: 'Send synthetic test submission' }).disabled, true);
  });

  it('opens the AEP destination renderer in mock mode while keeping missing-connector live mode gated', async () => {
    const api = createMockApi();
    await api.connect(tenant, credentials);
    sandbox.stub(global, 'window').value({
      location: new URL(`http://localhost:3000/tools/form-connections.html?mock=1&mode=destination&connector=aep#/${tenant.org}/${tenant.site}`),
    });
    await init(root);
    assert.ok(root.textContent.includes('AEP form destination'));
    assert.ok(getByLabelText(root, 'XDM schema'));
    window.location = new URL('http://localhost:3000/tools/form-connections.html?mode=destination#/o/s');
    await init(root);
    assert.ok(root.textContent.includes('not supported by this collector'));
  });

  it('surfaces non-advancing discovery pagination rather than using a silently truncated list', async () => {
    const listSchemas = sandbox.stub().resolves({
      items: [{ id: schemaId, title: 'Contact profile' }], nextCursor: 'same-page',
    });
    await renderDestination({
      root,
      tenant,
      api: { listConnections: async () => [connection], listSchemas },
    });
    assert.strictEqual(listSchemas.callCount, 2);
    assert.ok(root.textContent.includes('pagination did not advance'));
    assert.strictEqual(root.querySelector('form'), null);
  });
});
