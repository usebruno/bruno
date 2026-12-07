const byId = (id) => document.getElementById(id);
const api = window.socketDemo;
const timeline = byId('timeline');
let state = 'disconnected';

const setState = (next) => {
  state = next;
  byId('status').textContent = next;
  byId('connect').disabled = next !== 'disconnected';
  byId('disconnect').disabled = next === 'disconnected' || next === 'disconnecting';
  byId('send').disabled = next !== 'connected';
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
byId('clear').addEventListener('click', () => timeline.replaceChildren());
setState('disconnected');
