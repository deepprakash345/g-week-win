import { el, errorMessage } from '../../dom.js';
import { renderAddConnection } from '../../add-connection.js';

// eslint-disable-next-line import/prefer-default-export
export async function renderDestination({
  root, api, tenant, connector, formKey: initialKey,
}) {
  const state = { formKey: initialKey || '', validated: null };

  async function draw() {
    root.replaceChildren(el('p', {}, 'Loading…'));
    const msg = el('p', { class: 'fc-status', role: 'status' });

    const keyInput = el('input', {
      type: 'text', value: state.formKey, placeholder: '/path/to/form', 'aria-label': 'Form path',
    });
    if (state.formKey) keyInput.setAttribute('readonly', '');

    let connections;
    let current = null;
    try {
      connections = (await api.listConnections(tenant)).filter((c) => c.status === 'connected');
      if (state.formKey) current = await api.getDestination({ ...tenant, formKey: state.formKey });
    } catch (e) {
      root.replaceChildren(el('p', { class: 'fc-error', role: 'alert' }, errorMessage(e)));
      return;
    }

    const select = el('select', { 'aria-label': 'Connection' }, connections.map((c) => el('option', {
      value: c.id, selected: current?.connectionId === c.id,
    }, c.name)));
    const sheetInput = el('input', {
      type: 'text', placeholder: 'Spreadsheet URL or ID', 'aria-label': 'Spreadsheet URL or ID', value: current?.spreadsheetUrl || '',
    });
    const tabSelect = el('select', { 'aria-label': 'Tab' });
    const saveBtn = el('button', { type: 'button', class: 'fc-primary', disabled: true }, 'Save destination');
    const info = el('p', { class: 'fc-status' });

    if (current) {
      tabSelect.append(el('option', { value: current.tab }, current.tab));
      state.validated = { spreadsheetId: current.spreadsheetId };
      saveBtn.disabled = false;
    }

    const validate = el('button', {
      type: 'button',
      onclick: async () => {
        info.textContent = 'Checking…';
        saveBtn.disabled = true;
        try {
          const r = await api.validateTarget({
            ...tenant, connectionId: select.value, spreadsheet: sheetInput.value.trim(),
          });
          if (!r.editable) throw new Error('This connection cannot edit that spreadsheet.');
          state.validated = r;
          tabSelect.replaceChildren(...r.tabs.map((t) => el('option', { value: t }, t)));
          info.textContent = `Found “${r.title}”. Choose a tab.`;
          saveBtn.disabled = false;
        } catch (e) {
          state.validated = null;
          info.textContent = errorMessage(e);
        }
      },
    }, 'Validate');

    saveBtn.addEventListener('click', async () => {
      const formKey = keyInput.value.trim();
      if (!formKey || !state.validated) {
        msg.textContent = 'Enter the form path and validate the spreadsheet first.';
        return;
      }
      state.formKey = formKey;
      try {
        await api.saveDestination({
          ...tenant,
          formKey,
          provider: 'google-sheets',
          connectionId: select.value,
          spreadsheetId: state.validated.spreadsheetId,
          spreadsheetUrl: sheetInput.value.trim(),
          tab: tabSelect.value,
        });
        await draw();
        root.append(el('p', { class: 'fc-status', role: 'status' }, 'Destination saved.'));
      } catch (e) {
        msg.textContent = errorMessage(e);
      }
    });

    const removeBtn = current ? el('button', {
      type: 'button',
      onclick: async () => {
        try {
          await api.deleteDestination({ ...tenant, formKey: state.formKey });
          state.validated = null;
          await draw();
          root.append(el('p', { class: 'fc-status', role: 'status' }, 'Destination removed.'));
        } catch (e) {
          msg.textContent = errorMessage(e);
        }
      },
    }, 'Remove destination') : null;

    root.replaceChildren(
      el('label', {}, 'Form', keyInput),
      current ? el('p', { class: 'fc-note' }, `Current destination: Google Sheets · ${current.tab}`) : el('p', { class: 'fc-note' }, 'No destination set for this form.'),
      el('h2', {}, 'Google Sheets'),
      connections.length ? el('label', {}, 'Connection', select) : el('p', {}, 'No connected Google account yet. Add one below.'),
      el('h3', {}, 'Add connection'),
      renderAddConnection({
        api, tenant, connector, onConnected: draw,
      }),
      connections.length ? [
        el('label', {}, 'Spreadsheet', sheetInput), validate,
        el('label', {}, 'Tab', tabSelect), info,
        el('div', { class: 'fc-actions' }, saveBtn, removeBtn),
      ] : null,
      msg,
    );
  }
  await draw();
}
