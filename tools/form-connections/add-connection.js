import { el, errorMessage } from './dom.js';
import { connectConnector } from './connect-flow.js';

/** Starts authorization through the connector's normalized API. */
// eslint-disable-next-line import/prefer-default-export
export function renderAddConnection({
  api, tenant, connector, onConnected, reconnect = false,
}) {
  const providerName = connector.authName || connector.name;
  const label = `${reconnect ? 'Reconnect' : 'Connect'} ${providerName}`;
  const status = el('p', { class: 'fc-status', role: 'status' });
  const btn = el('button', { type: 'button', class: 'fc-primary' }, label);
  let controller;

  btn.addEventListener('click', () => {
    controller?.abort();
    controller = new AbortController();
    btn.disabled = true;
    status.textContent = `Opening ${providerName} sign-in…`;
    // Open the popup synchronously before the first await.
    connectConnector({
      api,
      tenant,
      providerName,
      attemptLifetimeMinutes: connector.attemptLifetimeMinutes,
      signal: controller.signal,
      onStatus: () => { status.textContent = `Waiting for you to finish in the ${providerName} window…`; },
    }).then(async (id) => {
      status.textContent = 'Connected.';
      await onConnected(id);
    }).catch((e) => {
      status.textContent = errorMessage(e);
    }).finally(() => { btn.disabled = false; });
  });

  const root = el('div', { class: 'fc-add' }, btn, status);
  root.cancel = () => controller?.abort();
  return root;
}
