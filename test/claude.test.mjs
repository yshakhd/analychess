// Drives the Claude side against a stand-in for the API, so it needs no account and costs nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

const listen = fn => new Promise(r => { const s = createServer(fn).listen(0, '127.0.0.1', () => r([s, `http://127.0.0.1:${s.address().port}`])); });
let asked, reply;
const [api, base] = await listen(async (req, res) => { let b = ''; for await (const c of req) b += c; asked = JSON.parse(b); reply(res); });
Object.assign(process.env, { ANTHROPIC_BASE_URL: base, ANTHROPIC_API_KEY: 'test', OLLAMA_URL: 'http://127.0.0.1:9' });
const { chat } = await import('../chat.mjs');
const [app, url] = await listen(chat);
test.after(() => { api.close(); app.close(); });
const say = async () => (await (await fetch(url, { method: 'POST', body: JSON.stringify({ coach: 'claude', messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }] }) })).text()).trim().split('\n').map(l => JSON.parse(l));

test('streams text and passes tool calls through whole', async () => {
  const ev = [
    { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } }, { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Look.' } }, { type: 'content_block_stop', index: 1 },
    { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 't', name: 'show', input: {} } }, { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"steps":[{"say":"x"}]}' } }, { type: 'content_block_stop', index: 2 },
    { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 5 } }, { type: 'message_stop' }];
  reply = res => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(ev.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('')); };
  const out = await say();
  assert.deepEqual(out[0], { text: 'Look.' });
  const { content, stop } = out.at(-1).done;
  assert.equal(stop, 'tool_use'); assert.equal(content[0].signature, 'sig'); assert.deepEqual(content[2].input, { steps: [{ say: 'x' }] });
  assert.equal(asked.model, 'claude-opus-5-6'); assert.equal(asked.tools.length, 4);
});
test('running out of credit is explained and marked as unavailable', async () => {
  reply = res => { res.writeHead(400, { 'content-type': 'application/json' }); res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } })); };
  const [e] = await say(); assert.match(e.error, /no credit left/); assert.equal(e.unavailable, true);
});
