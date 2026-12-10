import { el } from '../../dom.js';
import { renderAccess, aepErrorMessage } from './access.js';

async function allPages(load) {
  const items = [];
  const seen = new Set();
  let cursor;
  do {
    // eslint-disable-next-line no-await-in-loop
    const page = await load(cursor);
    items.push(...page.items);
    cursor = page.nextCursor;
    if (cursor && (seen.has(cursor) || seen.size >= 30)) {
      throw new Error('Resource list is too large or its pagination did not advance. Narrow the demo resources in AEP.');
    }
    seen.add(cursor);
  } while (cursor);
  return items;
}

function options(select, items, placeholder, selected = '') {
  select.replaceChildren(el('option', { value: '' }, placeholder), ...items.map((item) => el('option', { value: item.id, selected: item.id === selected }, item.title || item.name || item.id)));
}

// eslint-disable-next-line import/prefer-default-export
export async function renderDestination({
  root, api, tenant, formKey = '', onBack,
}) {
  const access = renderAccess(api, () => renderDestination({
    root, api, tenant, formKey, onBack,
  }));
  const status = el('p', { class: 'fc-status', role: 'status' });
  root.replaceChildren(...[
    el('h2', {}, 'AEP form destination'), access,
    onBack ? el('button', { type: 'button', onclick: onBack }, 'Back to connection') : null,
    status,
  ].filter(Boolean));
  status.textContent = 'Loading AEP connection and schemas...';
  let connection;
  let schemas;
  try {
    [[connection], schemas] = await Promise.all([
      api.listConnections(tenant), allPages((cursor) => api.listSchemas(tenant, cursor)),
    ]);
    if (!connection) throw new Error('Connect AEP for this site before configuring a form.');
  } catch (e) {
    status.textContent = aepErrorMessage(e);
    return;
  }

  const keyInput = el('input', {
    type: 'text', value: formKey, required: true, placeholder: '/forms/contact',
  });
  const schemaSelect = el('select', { required: true });
  const datasetSelect = el('select', { required: true, disabled: true });
  const flowSelect = el('select', { required: true, disabled: true });
  const inlet = el('p', { class: 'fc-note' });
  const mappingRows = el('div', { class: 'fc-mappings' });
  const save = el('button', { type: 'submit', class: 'fc-primary', disabled: true }, 'Save destination');
  const sample = el('textarea', { rows: 7, 'aria-label': 'Synthetic test values', spellcheck: 'false' });
  const confirm = el('input', { type: 'checkbox' });
  const test = el('button', { type: 'button', disabled: true }, 'Send synthetic test submission');
  const form = el('form', { class: 'fc-aep-destination' });
  const controls = el('fieldset', { class: 'fc-aep-fields' });
  form.append(controls);
  let fields = [];
  let flows = [];
  let generation = 0;
  let saved = null;
  let busy = false;
  let rows = [];

  function invalidate() {
    saved = null;
    test.disabled = true;
    confirm.checked = false;
  }
  function ready() {
    save.disabled = busy || !schemaSelect.value || !datasetSelect.value || !flowSelect.value;
    controls.disabled = busy;
    sample.disabled = busy;
    confirm.disabled = busy;
  }
  function setSample(mapping) {
    sample.value = JSON.stringify(Object.fromEntries(mapping.map((entry) => {
      let value = 'Demo';
      if (entry.type === 'boolean') value = true;
      else if (['number', 'integer'].includes(entry.type)) value = 1;
      else if (/email/i.test(entry.target)) value = 'aep-demo@example.com';
      return [entry.source, value];
    })), null, 2);
  }
  function addMapping(entry = {}) {
    const source = el('input', { type: 'text', value: entry.source || '', required: true });
    const target = el('select', { required: true });
    options(target, fields.map((field) => ({
      id: field.path,
      title: `${field.path} (${field.type}${field.required ? ', required' : ''}${field.identity ? ', identity' : ''})`,
    })), 'Select XDM field', entry.target);
    const row = { source, target };
    const node = el(
      'div',
      { class: 'fc-mapping-row' },
      el('label', {}, 'Form field key', source),
      el('label', {}, 'XDM property', target),
      el('button', {
        type: 'button',
        onclick: () => {
          rows = rows.filter((item) => item !== row);
          node.remove();
          invalidate();
        },
      }, 'Remove mapping'),
    );
    rows.push(row);
    mappingRows.append(node);
  }
  function mappings() {
    return rows.map(({ source, target }) => {
      const field = fields.find((item) => item.path === target.value);
      if (!field || !source.value.trim()) throw new Error('Complete every field mapping.');
      return { source: source.value.trim(), target: field.path, type: field.type };
    });
  }
  function updateFlow() {
    inlet.textContent = flows.find((flow) => flow.id === flowSelect.value)?.inletUrl || '';
    ready();
  }
  async function loadDataset(selectedFlow = '') {
    generation += 1;
    const version = generation;
    const datasetId = datasetSelect.value;
    invalidate();
    flowSelect.disabled = true;
    flows = [];
    options(flowSelect, [], 'Select a dataflow');
    inlet.textContent = '';
    ready();
    if (!datasetId) return;
    status.textContent = 'Finding authenticated XDM dataflows...';
    try {
      const result = await allPages((cursor) => api.listFlows(tenant, datasetId, cursor));
      if (version !== generation) return;
      flows = result;
      options(flowSelect, flows, 'Select a dataflow', selectedFlow);
      flowSelect.disabled = false;
      status.textContent = flows.length ? '' : 'No compatible authenticated XDM flow. Create one in AEP first.';
      updateFlow();
    } catch (e) {
      if (version === generation) status.textContent = aepErrorMessage(e);
    }
  }
  async function loadSchema(destination) {
    generation += 1;
    const version = generation;
    const schemaId = schemaSelect.value;
    invalidate();
    fields = [];
    flows = [];
    rows = [];
    mappingRows.replaceChildren();
    datasetSelect.disabled = true;
    flowSelect.disabled = true;
    options(datasetSelect, [], 'Select a dataset');
    options(flowSelect, [], 'Select a dataflow');
    inlet.textContent = '';
    ready();
    if (!schemaId) return;
    status.textContent = 'Loading schema fields and datasets...';
    try {
      const [schema, datasets] = await Promise.all([
        api.getSchema(tenant, schemaId),
        allPages((cursor) => api.listDatasets(tenant, schemaId, cursor)),
      ]);
      if (version !== generation) return;
      fields = schema.fields;
      options(datasetSelect, datasets, 'Select a dataset', destination?.datasetId);
      datasetSelect.disabled = false;
      (destination?.mapping || [{}]).forEach(addMapping);
      status.textContent = datasets.length ? '' : 'No dataset uses this schema. Create one in AEP first.';
      if (destination && datasetSelect.value) {
        await loadDataset(destination.flowId);
        if (schemaSelect.value === destination.schemaId && flowSelect.value === destination.flowId
          && destination.revision === connection.revision) {
          saved = destination;
          setSample(destination.mapping);
          test.disabled = false;
        }
      }
    } catch (e) {
      if (version === generation) status.textContent = aepErrorMessage(e);
    }
  }
  options(schemaSelect, schemas, 'Select a schema');
  options(datasetSelect, [], 'Select a dataset');
  options(flowSelect, [], 'Select a dataflow');
  schemaSelect.addEventListener('change', () => loadSchema());
  datasetSelect.addEventListener('change', () => loadDataset());
  flowSelect.addEventListener('change', () => { invalidate(); updateFlow(); });
  keyInput.addEventListener('input', invalidate);
  mappingRows.addEventListener('input', invalidate);
  mappingRows.addEventListener('change', invalidate);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy || !form.reportValidity()) return;
    busy = true;
    ready();
    test.disabled = true;
    status.textContent = 'Validating and saving destination...';
    try {
      const mapping = mappings();
      if (!mapping.length) throw new Error('Add at least one field mapping.');
      saved = await api.saveDestination(tenant, {
        formKey: keyInput.value.trim(),
        revision: connection.revision,
        schemaId: schemaSelect.value,
        datasetId: datasetSelect.value,
        flowId: flowSelect.value,
        mapping,
      });
      keyInput.value = saved.formKey;
      setSample(mapping);
      test.disabled = false;
      status.textContent = 'Destination saved. Ready for a synthetic test; profile visibility is not immediate.';
    } catch (e) {
      saved = null;
      status.textContent = aepErrorMessage(e);
    } finally {
      busy = false;
      ready();
    }
  });
  test.addEventListener('click', async () => {
    if (!saved || busy) return;
    if (!confirm.checked) {
      status.textContent = 'Confirm that the test writes synthetic data to AEP.';
      return;
    }
    test.disabled = true;
    busy = true;
    ready();
    status.textContent = 'Sending synthetic data to AEP...';
    try {
      const data = JSON.parse(sample.value);
      if (!data || Array.isArray(data) || typeof data !== 'object') {
        throw new Error('Synthetic test values must be a JSON object.');
      }
      const result = await api.testSubmission(tenant, saved.formKey, data);
      status.textContent = `Accepted by AEP. Transaction: ${result.xactionId}. Validation: ${result.validation}. Dataset/profile visibility may take 10-15 minutes.`;
    } catch (e) {
      status.textContent = e instanceof SyntaxError ? 'Synthetic test values must be valid JSON.' : aepErrorMessage(e);
    } finally {
      busy = false;
      test.disabled = !saved;
      ready();
    }
  });
  async function loadDestination() {
    if (busy || !keyInput.value.trim()) return;
    invalidate();
    busy = true;
    ready();
    status.textContent = 'Loading saved destination...';
    try {
      const destination = await api.getDestination(tenant, keyInput.value.trim());
      schemaSelect.value = destination.schemaId;
      if (!schemaSelect.value) throw new Error('The saved schema is no longer available. Select a schema and save again.');
      await loadSchema(destination);
      if (datasetSelect.value !== destination.datasetId
        || flowSelect.value !== destination.flowId) {
        status.textContent = 'The saved dataset or dataflow is no longer available. Select a destination and save again.';
      } else if (destination.revision !== connection.revision) {
        status.textContent = 'The connection changed. Revalidate and save this destination.';
      }
    } catch (e) {
      status.textContent = e.status === 404
        ? 'No destination saved for this form yet.' : aepErrorMessage(e);
    } finally {
      busy = false;
      ready();
    }
  }
  controls.append(
    el('p', { class: 'fc-note' }, `${connection.imsOrgId} / ${connection.sandboxName}. Use an existing authenticated HTTP API XDM flow.`),
    el('label', {}, 'Form action path', keyInput),
    el('button', { type: 'button', onclick: loadDestination }, 'Load saved destination'),
    el('p', { class: 'fc-note' }, 'Use the form action path sent to the collector, not the page URL. Main-branch EDS preview and live hosts are supported by default.'),
    el('label', {}, 'XDM schema', schemaSelect),
    el('label', {}, 'Dataset', datasetSelect),
    el('label', {}, 'Dataflow', flowSelect),
    inlet,
    el('h3', {}, 'Field mapping'),
    el('p', { class: 'fc-note' }, 'Enter the field keys sent by your form and map every required and identity property. Only scalar fields are supported.'),
    mappingRows,
    el('button', {
      type: 'button',
      onclick: () => { addMapping(); invalidate(); },
    }, 'Add field mapping'),
    save,
  );
  root.append(
    form,
    el('h3', {}, 'Synthetic test'),
    el('p', { class: 'fc-note' }, 'Save first, then use synthetic values only. This sends a real record to the selected AEP dataset.'),
    sample,
    el('label', { class: 'fc-confirm' }, confirm, ' I understand this writes synthetic data to AEP.'),
    test,
  );
  status.textContent = schemas.length ? '' : 'No compatible schemas found. Create a profile-enabled schema in AEP first.';
  if (formKey) await loadDestination();
}
