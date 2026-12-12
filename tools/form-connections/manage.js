import { el, errorMessage } from './dom.js';
import { renderAddConnection } from './add-connection.js';

function createConnectorCard(connector, tenant) {
  const { api } = connector;
  const titleId = `fc-${connector.id}-title`;
  const content = el('div', { class: 'fc-card-content' });
  const card = el(
    'article',
    { class: 'fc-card', 'aria-labelledby': titleId, 'data-connector': connector.id },
    el(
      'div',
      { class: 'fc-card-heading' },
      el('span', {
        class: `fc-card-icon${connector.iconUrl ? ' fc-card-icon-image' : ''}`,
        'aria-hidden': 'true',
      }, connector.iconUrl ? el('img', { src: connector.iconUrl, alt: '' }) : connector.icon),
      el('h2', { id: titleId }, connector.name),
    ),
    el('p', { class: 'fc-note' }, connector.description),
    content,
  );

  async function refresh() {
    content.replaceChildren(el('p', { class: 'fc-status', role: 'status' }, 'Loading connection…'));
    try {
      const [connection] = await api.listConnections(tenant);
      content.replaceChildren(...[
        el('span', {
          class: connection?.status === 'connected' ? 'fc-badge connected' : 'fc-badge',
        }, connection?.status || 'Not connected'),
        connection?.connectedAt ? el(
          'p',
          { class: 'fc-note' },
          'Connected at ',
          el('time', { datetime: connection.connectedAt }, connection.connectedAt),
        ) : null,
        connection && !connector.renderConnection ? el('p', { class: 'fc-note' }, 'Reconnecting replaces the connection for this site after authorization succeeds.') : null,
        (connector.renderConnection || renderAddConnection)({
          api, tenant, connector, connection, onConnected: refresh, reconnect: !!connection,
        }),
      ].filter(Boolean));
    } catch (e) {
      content.replaceChildren(
        el('p', { class: 'fc-error', role: 'alert' }, connector.renderConnection ? e.message : errorMessage(e)),
        el('button', { type: 'button', onclick: refresh }, 'Retry'),
      );
      if (connector.renderConnection) {
        content.append(connector.renderConnection({
          api, tenant, connector, onConnected: refresh,
        }));
      }
    }
  }

  return { card, refresh };
}

// Each connector loads and refreshes independently so one failure cannot hide the others.
// eslint-disable-next-line import/prefer-default-export
export async function renderManage({ root, connectors, tenant }) {
  const cards = connectors.map((connector) => createConnectorCard(connector, tenant));
  root.replaceChildren(el('div', { class: 'fc-grid' }, cards.map(({ card }) => card)));
  await Promise.all(cards.map(({ refresh }) => refresh()));
}
