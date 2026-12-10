import { el, errorMessage } from '../../dom.js';

export function aepErrorMessage(error) {
  if ([401, 403].includes(error?.status)) {
    return error.message || 'Unlock the collector with an authorized management token.';
  }
  return errorMessage(error);
}

export function renderAccess(api, onUnlocked) {
  if (!api.setManagementToken) return null;
  const input = el('input', { type: 'password', autocomplete: 'off' });
  const status = el('p', { class: 'fc-status', role: 'status' });
  const button = el('button', { type: 'button' }, 'Unlock collector');
  button.addEventListener('click', async () => {
    if (!input.value.trim()) {
      status.textContent = 'Enter the collector management token.';
      return;
    }
    api.setManagementToken(input.value);
    input.value = '';
    button.disabled = true;
    try {
      await onUnlocked();
    } catch (e) {
      status.textContent = aepErrorMessage(e);
    } finally {
      button.disabled = false;
    }
  });
  return el(
    'details',
    { class: 'fc-access' },
    el('summary', {}, 'Collector access'),
    el('p', { class: 'fc-note' }, 'Use the demo collector management token, not your AEP client secret. It stays in memory and must be entered again after a reload.'),
    el('label', {}, 'Collector management token', input),
    button,
    status,
  );
}
