const byId = (id) => document.getElementById(id);
const api = window.socketDemo;
const timeline = byId('timeline');
let state = 'disconnected';
let draftEvents = [];

const setState = (next) => {
  state = next;
  byId('status').textContent = next;
  byId('connect').disabled = next !== 'disconnected';
  byId('disconnect').disabled = next === 'disconnected' || next === 'disconnecting';
  byId('send').disabled = next !== 'connected';
  byId('load-profile').disabled = next !== 'disconnected';
  byId('import-draft').disabled = next !== 'disconnected';
};
const append = (event) => {
  const item = document.createElement('li');
  const heading = document.createElement('strong');
  heading.textContent = [event.type, event.event].filter(Boolean).join(' · ');
  const body = document.createElement('pre');
  body.textContent = JSON.stringify(event, null, 2);
  item.append(heading, body);
  timeline.prepend(item);
  while (timeline.children.length > 200) timeline.lastElementChild.remove();
};
const reportError = (error) => append({ type: 'error', message: error.message });
const unsubscribe = api.onEvent((event) => {
  append(event);
  if (event.type === 'connecting' || event.type === 'connected') setState(event.type);
  if (event.type === 'error' || event.type === 'disconnected') setState('disconnected');
});
window.addEventListener('unload', unsubscribe, { once: true });

byId('connection').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (state !== 'disconnected') return;
  setState('connecting');
  try {
    await api.connect({
      url: byId('url').value, path: byId('path').value,
      transport: byId('transport').value, auth: JSON.parse(byId('auth').value)
    });
  } catch (error) { reportError(error); setState('disconnected'); }
});
byId('disconnect').addEventListener('click', async () => {
  setState('disconnecting');
  try { await api.disconnect(); } catch (error) { reportError(error); }
  finally { setState('disconnected'); }
});
byId('message').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (state !== 'connected') return;
  try {
    const acknowledgement = byId('ack').checked;
    const result = await api.send({
      event: byId('event').value, args: JSON.parse(byId('args').value),
      acknowledgement, timeout: Number(byId('timeout').value)
    });
    if (acknowledgement) append({ type: 'acknowledgement', args: result });
  } catch (error) { reportError(error); }
});
byId('save-profile').addEventListener('click', async () => {
  try {
    const saved = await api.saveProfile({ url: byId('url').value, path: byId('path').value, transport: byId('transport').value });
    if (saved) append({ type: 'profile', message: 'Connection profile saved' });
  } catch (error) { reportError(error); }
});
byId('load-profile').addEventListener('click', async () => {
  if (state !== 'disconnected') return;
  try {
    const profile = await api.loadProfile();
    if (!profile || state !== 'disconnected') return;
    byId('url').value = profile.url;
    byId('path').value = profile.path;
    byId('transport').value = profile.transport;
    byId('auth').value = '{}';
    append({ type: 'profile', message: 'Connection profile loaded; enter authentication again' });
  } catch (error) { reportError(error); }
});
const chooseDraftEvent = (index) => {
  const event = draftEvents[index];
  if (!event) return;
  byId('event').value = event.event;
  byId('args').value = JSON.stringify(event.args, null, 2);
  byId('ack').checked = event.acknowledgement;
  byId('timeout').value = String(event.timeout);
};
const applyDraft = (draft) => {
  byId('url').value = draft.request.url;
  byId('path').value = draft.request.path;
  byId('transport').value = draft.request.transport;
  byId('auth').value = '{}';
  draftEvents = draft.request.events;
  const select = byId('draft-events');
  select.replaceChildren();
  if (!draftEvents.length) {
    const placeholder = document.createElement('option');
    placeholder.textContent = 'No imported events';
    placeholder.value = '';
    select.append(placeholder);
    byId('event').value = '';
    byId('args').value = '[]';
    byId('ack').checked = false;
    byId('timeout').value = '5000';
  } else {
    draftEvents.forEach((event, index) => {
      const option = document.createElement('option');
      option.value = String(index);
      option.textContent = `${index + 1}. ${event.event}`;
      select.append(option);
    });
    chooseDraftEvent(0);
  }
  select.disabled = !draftEvents.length;
  byId('draft-name').textContent = draft.name + ' · ' + draftEvents.length + ' event(s)';
  append({ type: 'draft', message: 'Imported draft; review URL and event before connecting. Enter auth separately.' });
};
byId('draft-events').addEventListener('change', () => chooseDraftEvent(Number(byId('draft-events').value)));
byId('import-draft').addEventListener('click', async () => {
  if (state !== 'disconnected') return;
  try {
    const draft = await api.importDraft();
    if (draft && state === 'disconnected') applyDraft(draft);
  } catch (error) { reportError(error); }
});
byId('clear').addEventListener('click', () => timeline.replaceChildren());
setState('disconnected');
