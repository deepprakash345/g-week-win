import { el, errorMessage } from './dom.js';
import { renderAddConnection } from './add-connection.js';

// eslint-disable-next-line import/prefer-default-export
export async function renderManage({ root, api, tenant }) {
  root.replaceChildren(el('p', {}, 'Loading connections…'));

  async function refresh() {
    let list;
    try {
      list = await api.listConnections(tenant);
    } catch (e) {
      root.replaceChildren(el('p', { class: 'fc-error', role: 'alert' }, errorMessage(e)));
      return;
    }
    const [connection] = list;

    root.replaceChildren(
      el('p', { class: 'fc-note' }, `Google Sheets connection for ${tenant.org}/${tenant.site}.`),
      el('h2', {}, 'Google Sheets'),
      connection ? el(
        'p',
        {},
        el('span', { class: connection.status === 'connected' ? 'fc-badge connected' : 'fc-badge' }, connection.status),
        connection.connectedAt ? [' · Connected at ', el('time', { datetime: connection.connectedAt }, connection.connectedAt)] : null,
      ) : el('p', {}, 'No Google connection yet.'),
      el('p', { class: 'fc-note' }, connection
        ? 'Reconnecting replaces the Google connection for this site after authorization succeeds.'
        : 'Connect Google to authorize access to your spreadsheets for this site.'),
      renderAddConnection({
        api, tenant, onConnected: refresh, label: connection ? 'Reconnect Google' : 'Connect Google',
      }),
    );
  }
  await refresh();
}
