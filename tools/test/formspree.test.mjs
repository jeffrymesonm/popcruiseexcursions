/**
 * formspree.test.mjs — Tests for the sender shared by the email booking and the PayPal checkout
 * (assets/js/formspree.js, window.SiteFormspree). The script runs in a sandbox with a stand-in for fetch: no test
 * ever reaches Formspree. Run with: node --test "tools/test/*.test.mjs"
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENDPOINT = 'https://formspree.io/f/test';

/**
 * Loads assets/js/formspree.js in a sandbox.
 * @param {Function|undefined} fetchStub - Stand-in for fetch (undefined: a browser without fetch).
 * @returns {{api: object, requests: object[], timers: object[], aborted: () => boolean}} window.SiteFormspree, the
 *   requests made, the timers set and whether the request was aborted.
 */
function load(fetchStub) {
  const requests = [];
  const timers = [];
  let aborted = false;
  const context = vm.createContext({
    URLSearchParams,
    AbortController: class { constructor() { this.signal = {}; } abort() { aborted = true; } },
    setTimeout: (fn, ms) => timers.push({ fn, ms, cleared: false }),
    clearTimeout: (id) => { timers[id - 1].cleared = true; }
  });
  if (fetchStub) {
    context.fetch = (url, init) => {
      requests.push({ url, init, body: Object.fromEntries(new URLSearchParams(String(init.body))) });
      return fetchStub();
    };
  }
  context.window = context;
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets/js/formspree.js'), 'utf8'), context);
  return { api: context.SiteFormspree, requests, timers, aborted: () => aborted };
}

test('send posts the fields form-encoded, without the empty ones, and resolves true when accepted', async () => {
  const { api, requests, timers } = load(() => Promise.resolve({ ok: true }));
  assert.equal(await api.send(ENDPOINT, { _subject: 'Reserva', message: 'Línea 1\nLínea 2', email: 'a@b.co', ship: '' }), true);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, ENDPOINT);
  assert.equal(requests[0].init.method, 'POST');
  assert.deepEqual({ ...requests[0].init.headers }, { Accept: 'application/json' });
  assert.deepEqual(requests[0].body, { _subject: 'Reserva', message: 'Línea 1\nLínea 2', email: 'a@b.co' });
  assert.equal(timers[0].cleared, true);
});

test('send resolves false when Formspree refuses, the connection fails or the browser has no fetch', async () => {
  assert.equal(await load(() => Promise.resolve({ ok: false })).api.send(ENDPOINT, { message: 'x' }), false);
  assert.equal(await load(() => Promise.reject(new Error('offline'))).api.send(ENDPOINT, { message: 'x' }), false);
  assert.equal(await load(undefined).api.send(ENDPOINT, { message: 'x' }), false);
});

test('send gives up after 15 seconds', () => {
  const { api, timers, aborted } = load(() => new Promise(() => {}));
  api.send(ENDPOINT, { message: 'x' });
  assert.equal(timers[0].ms, 15000);
  assert.equal(aborted(), false);
  timers[0].fn();
  assert.equal(aborted(), true);
});

test('isEmail accepts real addresses and refuses typos', () => {
  const { api } = load(undefined);
  for (const good of ['ana@gmail.com', ' ana.perez+tour@mail.example.co.uk ', 'JOSÉ@correo.do']) assert.equal(api.isEmail(good), true, good);
  for (const bad of ['', 'ana', 'ana@', 'ana@gmail', '@gmail.com', 'ana perez@gmail.com', 'ana@gmail.', 'a@b@c.com']) assert.equal(api.isEmail(bad), false, bad);
});

test('endpoint reads a Formspree form address and refuses anything else', () => {
  const { api } = load(undefined);
  const element = (value) => ({ getAttribute: (name) => (name === 'data-formspree-endpoint' ? value : null) });
  assert.equal(api.endpoint(element(' https://formspree.io/f/xzerjbpg ')), 'https://formspree.io/f/xzerjbpg');
  for (const bad of ['', null, 'http://formspree.io/f/abc', 'https://evil.example/f/abc', 'https://formspree.io/f/']) {
    assert.equal(api.endpoint(element(bad)), null, String(bad));
  }
  assert.equal(api.endpoint(null), null);
});
