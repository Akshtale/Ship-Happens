// Choosing the AI model. The server finds model servers and says what they offer; this window only picks one of those.
// No model is needed for anything: without one the incident agent uses its rules and Shippy answers from its notes.
import { $, api, store, toast } from './util.js';

const el = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text !== undefined) node.textContent = text; return node; };
const keyOf = (choice) => (choice ? `${choice.provider}\n${choice.model}` : '');

function option(value, checked, title, detail, disabled = false) {
  const label = el('label', 'md-option');
  const radio = el('input');
  radio.type = 'radio'; radio.name = 'mdChoice'; radio.value = value; radio.checked = checked; radio.disabled = disabled;
  const words = el('span');
  words.append(el('b', '', title), el('small', '', detail));
  label.append(radio, words);
  return label;
}

async function render(fresh) {
  const list = $('#mdList'), state = $('#mdState');
  state.textContent = 'Looking for model servers…';
  list.replaceChildren();
  let found;
  try { found = await api('GET', `/models${fresh ? '?refresh=1' : ''}`); } catch (e) { state.textContent = `Could not look for models: ${e.message}`; return; }
  const current = keyOf(found.current);
  list.append(option('', !found.current, 'No model', 'The incident agent uses its rules and Shippy answers from its notes. Everything works.'));
  let models = 0;
  for (const server of found.servers) {
    const group = el('fieldset', 'md-server');
    group.append(el('legend', '', `${server.name}${server.remote ? ' · not on this machine' : ''}`));
    if (server.error) group.append(el('p', 'fine', `This server ${server.error}.`));
    else if (!server.models.length) group.append(el('p', 'fine', 'It lists no models. Pull or load one, then press Refresh.'));
    if (server.remote) group.append(el('p', 'fine md-warn', 'A remote server receives identity traits, error texts, release notes and segment rules. Use test data.'));
    for (const m of server.models) {
      models += 1;
      const detail = m.tools === true ? 'Supports tool calling: works for the agent and Shippy.' : m.tools === false ? 'No tool calling: Shippy only; the agent would fall back to its rules.' : 'Tool support unknown. The agent needs it.';
      group.append(option(keyOf({ provider: server.id, model: m.id }), current === keyOf({ provider: server.id, model: m.id }), m.id, detail));
    }
    list.append(group);
  }
  state.textContent = found.servers.length ? `${models} model${models === 1 ? '' : 's'} found.` : 'No model server found on this machine.';
  $('#mdHelp').open = !models;
}

async function choose(choice) {
  const result = await api('POST', '/model', choice || { model: null });
  store.set('sh_model', JSON.stringify(result.current || { model: null }));
  window.dispatchEvent(new Event('sh:model'));
  return result;
}

export function openModels() {
  $('#dlgModel').showModal();
  render(true);
}

/** Put back the choice made earlier in this browser; the server forgets it when it restarts. */
export async function restoreModel() {
  let saved;
  try { saved = JSON.parse(store.get('sh_model') || 'null'); } catch { saved = null; }
  if (!saved) return;
  try {
    const found = await api('GET', '/models');
    if (keyOf(found.current) !== keyOf(saved.model ? saved : null)) await choose(saved.model ? saved : null);
  } catch { /* that model is not available now; the server's own setting stands */ }
}

export function startModels() {
  const dialog = $('#dlgModel');
  $('#btnModels').onclick = openModels;
  $('#mdClose').onclick = () => dialog.close();
  $('#mdRefresh').onclick = () => render(true);
  $('#mdForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const value = new FormData(e.target).get('mdChoice');
    if (value === null) return;
    const [provider, model] = String(value).split('\n');
    try {
      const result = await choose(value ? { provider, model } : null);
      toast(result.current ? `Using ${result.current.model}.` : 'No model: the rules and notes are used.');
      dialog.close();
    } catch (error) { toast(error.message, 'error'); render(true); }
  });
}
