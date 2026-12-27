import test from 'node:test';
import assert from 'node:assert/strict';
import { BridgeClient } from '../src/bridge-client.js';

test('default fetch keeps WorkerGlobalScope/globalThis receiver (prevents Illegal invocation)', async () => {
  const originalFetch = globalThis.fetch;
  let receiver = null;
  globalThis.fetch = async function (url, init) {
    receiver = this;
    assert.equal(url, 'https://127.0.0.1:27124/thought-hub/v1/health/');
    assert.equal(init.method, 'GET');
    return new Response(JSON.stringify({ ok: true, data: { status: 'ready' } }), {
      status: 200, headers: { 'content-type': 'application/json' }
    });
  };
  try {
    const client = new BridgeClient({ baseUrl: 'https://127.0.0.1:27124', token: 'test-token' });
    const result = await client.health();
    assert.equal(result.status, 'ready');
    assert.equal(receiver, globalThis, 'fetch must be invoked with the global worker/window as this');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('injected fetch implementation remains injectable for tests', async () => {
  let called = false;
  const client = new BridgeClient({
    baseUrl: 'https://127.0.0.1:27124',
    token: 'test-token',
    fetchImpl: async (_url, init) => {
      called = true;
      assert.equal(init.headers.Authorization, 'Bearer test-token');
      return new Response(JSON.stringify({ ok: true, data: { status: 'ready' } }), { status: 200 });
    }
  });
  assert.equal((await client.status('conv_fixture')).status, 'ready');
  assert.equal(called, true);
});
