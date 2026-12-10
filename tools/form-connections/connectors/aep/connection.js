import { el } from '../../dom.js';
import { renderAccess, aepErrorMessage } from './access.js';
import { renderDestination } from './destination.js';

// eslint-disable-next-line import/prefer-default-export
export function renderConnection({
  api, tenant, connection, onConnected,
}) {
  const root = el('div', { class: 'fc-aep' });
  const status = el('p', { class: 'fc-status', role: 'status' });
  const inputs = {};
  const form = el('form', { class: 'fc-aep-credentials', hidden: true });
  [
    ['imsOrgId', 'AEP organization ID', 'text', 'Organization ID from Developer Console'],
    ['clientId', 'Client ID', 'text', 'OAuth Server-to-Server client ID'],
    ['clientSecret', 'Client secret', 'password', 'OAuth Server-to-Server client secret'],
    ['scopes', 'Scopes', 'text', 'Comma-separated scopes from Developer Console'],
    ['sandboxName', 'Sandbox API name', 'text', 'For example: prod'],
  ].forEach(([name, label, type, placeholder]) => {
    const input = el('input', {
      name,
      type,
      placeholder,
      required: true,
      autocomplete: 'off',
      value: name === 'imsOrgId' || name === 'sandboxName' ? connection?.[name] || '' : '',
    });
    inputs[name] = input;
    form.append(el('label', {}, label, input));
  });
  const save = el('button', { type: 'submit', class: 'fc-primary' }, 'Validate and save');
  const cancel = el('button', { type: 'button' }, 'Cancel');
  const open = el('button', { type: 'button', class: 'fc-primary' }, connection ? 'Replace AEP connection' : 'Connect AEP');
  open.addEventListener('click', () => {
    form.hidden = false;
    open.hidden = true;
    inputs.imsOrgId.focus();
  });
  cancel.addEventListener('click', () => {
    inputs.clientSecret.value = '';
    form.hidden = true;
    open.hidden = false;
    status.textContent = '';
  });
  form.append(
    el('p', { class: 'fc-note' }, 'Uses production Adobe endpoints. This validates API access; it does not create AEP resources or configure form submissions.'),
    save,
    cancel,
  );
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (save.disabled || !form.reportValidity()) return;
    save.disabled = true;
    cancel.disabled = true;
    status.textContent = 'Validating credentials and sandbox access...';
    const credentials = Object.fromEntries(Object.entries(inputs)
      .map(([name, input]) => [name, name === 'clientSecret' ? input.value : input.value.trim()]));
    try {
      await api.connect(tenant, credentials);
      inputs.clientSecret.value = '';
      await onConnected();
    } catch (e) {
      status.textContent = aepErrorMessage(e);
    } finally {
      credentials.clientSecret = '';
      inputs.clientSecret.value = '';
      save.disabled = false;
      cancel.disabled = false;
    }
  });
  root.append(...[
    renderAccess(api, onConnected),
    connection ? el('p', { class: 'fc-note' }, `${connection.imsOrgId} / ${connection.sandboxName}`) : null,
    connection ? el('p', { class: 'fc-note' }, `API access last validated ${connection.lastValidatedAt}. A form destination must be configured separately.`) : null,
    connection ? el('p', { class: 'fc-note' }, 'Replacing credentials creates a new revision. Revalidate and save existing form destinations afterwards.') : null,
    open,
    form,
    status,
    connection ? el('button', {
      type: 'button',
      onclick: () => renderDestination({
        root, api, tenant, onBack: onConnected,
      }),
    }, 'Configure a form') : null,
  ].filter(Boolean));
  return root;
}
