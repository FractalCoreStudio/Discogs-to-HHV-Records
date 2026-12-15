import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const worker = readFileSync(new URL('../background/service-worker.js', import.meta.url), 'utf8');

function startWorker() {
  let listener;
  let access;
  const settings = {
    discogsToken: 'test-only', discogsUsername: 'listener', discogsConnected: true,
    forceLeftAlign: true, showInlinePrices: false
  };
  const chrome = {
    runtime: {
      id: 'hhv',
      getURL: path => 'chrome-extension://hhv/' + path,
      onMessage: { addListener: fn => { listener = fn; } }
    },
    storage: {
      local: {
        setAccessLevel: ({ accessLevel }) => { access = accessLevel; },
        get: async keys => Object.fromEntries(keys.map(key => [key, settings[key]]))
      },
      onChanged: { addListener() {} }
    }
  };
  runInNewContext(worker, { chrome, URL, console });
  assert.equal(access, 'TRUSTED_CONTEXTS');
  return (message, sender = { id: 'hhv', url: 'https://www.hhv.de/' }) =>
    new Promise(resolve => listener(message, sender, value => resolve(structuredClone(value))));
}

test('content scripts receive only display settings and public account state', async () => {
  const send = startWorker();
  assert.deepEqual(await send({ action: 'CHECK_AUTH' }), {
    success: true, auth: { username: 'listener', connected: true }
  });
  assert.deepEqual(await send({ action: 'GET_DISPLAY_SETTINGS' }), {
    forceLeftAlign: true, showInlinePrices: false
  });
});

test('rejects external senders and token changes outside the popup', async () => {
  const send = startWorker();
  assert.equal((await send({ action: 'CHECK_AUTH' }, { id: 'other' })).success, false);
  assert.equal((await send({ action: 'VERIFY_TOKEN' })).error, 'Unauthorized sender');
  const popup = { id: 'hhv', url: 'chrome-extension://hhv/popup/popup.html' };
  assert.equal((await send({ action: 'VERIFY_TOKEN', token: '' }, popup)).error, 'Token is empty');
});

test('only numeric identifiers enter Discogs API paths', async () => {
  const send = startWorker();
  for (const action of ['ADD_TO_WANTLIST', 'REMOVE_FROM_WANTLIST', 'GET_DISCOGS_RELEASE_DETAILS', 'GET_DISCOGS_MASTER_VERSIONS']) {
    const response = await send({ action, releaseId: 'invalid', masterId: 'invalid' });
    assert.equal(response.error, 'Invalid Discogs ID');
  }
});
