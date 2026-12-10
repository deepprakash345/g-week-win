import connectors from './connectors/index.js';
import {
  parseMode, parseTenant, resolveBaseUrl, useMock,
} from './config.js';
import { el } from './dom.js';
import { renderManage } from './manage.js';

async function loadSdk() {
  // Outside da.live (local ?mock=1 development) the SDK handshake never completes.
  // eslint-disable-next-line import/no-unresolved
  const { default: sdk } = await import('https://da.live/nx/utils/sdk.js');
  return sdk;
}

export default async function init(root = document.getElementById('app')) {
  const { search, hash, hostname } = window.location;
  const params = new URLSearchParams(search);
  const baseUrl = resolveBaseUrl(search, hostname);
  const mock = useMock(search, baseUrl);
  const mode = parseMode(search);

  const selectedConnector = connectors.find(({ id }) => id === params.get('connector'));
  if (mode === 'destination' && !mock && !selectedConnector?.renderDestination) {
    root.replaceChildren(
      el('h1', {}, 'Form destination'),
      el('p', { class: 'fc-note', role: 'status' }, 'Form destinations are not supported by this collector. Only site-level connector authorization is available.'),
    );
    return;
  }

  let sdk = {};
  if (!mock || params.get('sdk') === '1') sdk = await loadSdk();
  const { context, token } = sdk;

  // The SDK context identifies the hosting repo, so the target tenant comes from the hash.
  const tenant = parseTenant(hash)
    || (params.get('org') && params.get('site') ? { org: params.get('org'), site: params.get('site') } : null);

  const header = el('header', {}, el('h1', {}, mode === 'destination' ? 'Form destination' : 'Form connections'));
  if (mock) header.append(el('p', { class: 'fc-banner' }, 'Mock mode: no real backend is called.'));

  if (!tenant) {
    root.replaceChildren(header, el('p', { class: 'fc-error', role: 'alert' }, 'Open this app from a site\'s Apps card so the target org and site are known.'));
    return;
  }
  header.append(el('p', { class: 'fc-tenant' }, `${tenant.org} / ${tenant.site}`));
  const body = el('section', {});
  root.replaceChildren(header, body);

  if (mode === 'destination') {
    const connector = params.get('connector')
      ? selectedConnector
      : connectors.find((entry) => entry.renderMockDestination);
    const renderDestination = connector?.renderDestination
      || (mock && connector?.renderMockDestination);
    if (!renderDestination) {
      body.append(el('p', { class: 'fc-error', role: 'alert' }, 'This connector does not support mock destinations.'));
      return;
    }
    const formKey = params.get('path') || context?.path || '';
    await renderDestination({
      root: body,
      api: mock ? connector.createMockApi()
        : connector.createApi({ baseUrl, getToken: () => token }),
      tenant,
      formKey,
      connector,
    });
  } else {
    await renderManage({
      root: body,
      tenant,
      connectors: connectors.map((connector) => ({
        ...connector,
        api: mock
          ? connector.createMockApi()
          : connector.createApi({ baseUrl, getToken: () => token }),
      })),
    });
  }
}
