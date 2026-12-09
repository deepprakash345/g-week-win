import { el, errorMessage } from './dom.js';
import { connectGoogle } from './connect-flow.js';

/** Starts site-level Google authorization. */
// eslint-disable-next-line import/prefer-default-export
export function renderAddConnection({
  api, tenant, onConnected, label = 'Connect Google',
}) {
  const status = el('p', { class: 'fc-status', role: 'status' });
  const btn = el('button', { type: 'button', class: 'fc-primary' }, label);
  let controller;

  btn.addEventListener('click', () => {
    controller?.abort();
    controller = new AbortController();
    btn.disabled = true;
    status.textContent = 'Opening Google sign-in…';
    // connectGoogle opens the popup synchronously before its first await.
    connectGoogle({
      api,
      tenant,
      signal: controller.signal,
      onStatus: () => { status.textContent = 'Waiting for you to finish in the Google window…'; },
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
