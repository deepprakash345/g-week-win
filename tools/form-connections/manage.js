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
    const msg = el('p', { class: 'fc-status', role: 'status' });
    const rows = list.map((c) => {
      const connected = c.status === 'connected';
      const actions = [];
      if (!connected) {
        actions.push(renderAddConnection({
          api, tenant, connectionId: c.id, label: 'Reconnect', onConnected: refresh,
        }));
      } else {
        actions.push(el('button', {
          type: 'button',
          onclick: async () => {
            // eslint-disable-next-line no-alert
            if (!window.confirm(`Disconnect "${c.name}"? Forms using it will stop working with this connection.`)) return;
            try {
              const { boundForms = [] } = await api.disconnect({ ...tenant, connectionId: c.id });
              await refresh();
              if (boundForms.length) {
                root.append(el('p', { class: 'fc-status' }, `Forms that used this connection: ${boundForms.join(', ')}`));
              }
            } catch (e) {
              msg.textContent = errorMessage(e);
            }
          },
        }, 'Disconnect'));
      }
      return el('li', {}, el('strong', {}, c.name), ' · Google Sheets · ', el('span', { class: `fc-badge ${c.status}` }, connected ? 'Connected' : 'Disconnected'), actions);
    });

    root.replaceChildren(
      el('p', { class: 'fc-note' }, `Connections are shared by authorized authors of ${tenant.org}/${tenant.site}, not private to you.`),
      list.length ? el('ul', { class: 'fc-list' }, rows) : el('p', {}, 'No connections yet.'),
      el('h2', {}, 'Add connection'),
      el('p', { class: 'fc-note' }, 'Google Sheets: requests access to your Google spreadsheets so form data can be saved to a sheet you choose.'),
      renderAddConnection({ api, tenant, onConnected: refresh }),
      msg,
    );
  }
  await refresh();
}
