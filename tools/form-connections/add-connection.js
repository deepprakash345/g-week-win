import { el, errorMessage } from './dom.js';
import { connectGoogle } from './connect-flow.js';

/** Shared "pick or add a Google connection" control used by both modes. */
// eslint-disable-next-line import/prefer-default-export
export function renderAddConnection({
  api, tenant, onConnected, connectionId, label = 'Connect Google',
}) {
  const status = el('p', { class: 'fc-status', role: 'status' });
  const name = el('input', {
    type: 'text', placeholder: 'Connection name', 'aria-label': 'Connection name',
  });
  const btn = el('button', { type: 'button', class: 'fc-primary' }, label);
  let controller;

  btn.addEventListener('click', () => {
    if (!connectionId && !name.value.trim()) {
      status.textContent = 'Enter a connection name first.';
      return;
    }
    controller?.abort();
    controller = new AbortController();
    btn.disabled = true;
    status.textContent = 'Opening Google sign-in…';
    // connectGoogle opens the popup synchronously before its first await.
    connectGoogle({
      api,
      tenant,
      name: name.value.trim(),
      connectionId,
      signal: controller.signal,
      onStatus: () => { status.textContent = 'Waiting for you to finish in the Google window…'; },
    }).then((id) => {
      status.textContent = 'Connected.';
      onConnected(id);
    }).catch((e) => {
      status.textContent = errorMessage(e);
    }).finally(() => { btn.disabled = false; });
  });

  const root = el('div', { class: 'fc-add' }, connectionId ? null : name, btn, status);
  root.cancel = () => controller?.abort();
  return root;
}
