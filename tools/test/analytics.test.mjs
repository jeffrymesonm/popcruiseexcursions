/**
 * analytics.test.mjs — The notice about visit statistics (assets/js/analytics.js) in a fake browser, and what every
 * generated page carries for it.
 * Run with: node --test "tools/test/*.test.mjs"
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { build } from '../build.mjs';
import { SITE } from '../site.config.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ID = SITE.analyticsId;
const HOST = new URL(SITE.origin).hostname;
const TAG = `https://www.googletagmanager.com/gtag/js?id=${ID}`;
const SOURCE = fs.readFileSync(path.join(ROOT, 'assets/js/analytics.js'), 'utf8');

/**
 * A fake element: attributes, one listener per event, hidden and focus.
 * @param {Object<string, string>} [attrs] - Its attributes.
 * @returns {object} The element.
 */
const element = (attrs = {}) => ({
  hidden: true, focused: 0, parentElement: { hidden: true },
  getAttribute: (name) => attrs[name] ?? null,
  addEventListener(type, listener) { this[type] = listener; },
  focus() { this.focused += 1; }
});

/**
 * Runs analytics.js in a fake browser.
 * @param {object} [options] - saved answer, host, cookies, blocked (the browser refuses storage), and hero (the page
 *   has the hero's buttons; watch.report() says whether they are where the notice goes).
 * @returns {object} The page's parts and what the script did.
 */
function run({ saved, host = HOST, cookies = [], blocked = false, hero = false } = {}) {
  const yes = element({ 'data-consent-answer': 'yes' });
  const no = element({ 'data-consent-answer': 'no' });
  const opener = element();
  const classes = new Set();
  const classList = {
    add: (name) => classes.add(name), remove: (name) => classes.delete(name), contains: (name) => classes.has(name),
    toggle: (name, on) => (on ? classes.add(name) : classes.delete(name))
  };
  const watch = { on: false };
  const notice = { ...element({ 'data-id': ID, 'data-host': HOST }), offsetTop: 500, classList, querySelectorAll: () => [yes, no], querySelector: () => yes };
  const store = saved ? { 'site-statistics': saved } : {};
  const guard = (fn) => (...args) => { if (blocked) throw new Error('blocked'); return fn(...args); };
  const scripts = [];
  const written = [];
  const events = {};
  const window = {
    location: { hostname: host },
    localStorage: { getItem: guard((key) => store[key] ?? null), setItem: guard((key, value) => { store[key] = value; }) },
    addEventListener: (type, listener) => { events[type] = listener; },
    removeEventListener: (type) => { delete events[type]; },
    IntersectionObserver: class {
      constructor(callback, { rootMargin }) { Object.assign(watch, { rootMargin, report: (isIntersecting) => callback([{ isIntersecting }]) }); }
      observe() { watch.on = true; }
      disconnect() { watch.on = false; }
    }
  };
  const document = {
    head: { appendChild: (script) => scripts.push(script.src) },
    createElement: () => ({}),
    querySelector: (selector) => (selector === '.hero__actions' ? (hero ? {} : null) : notice),
    querySelectorAll: () => [opener],
    get cookie() { return cookies.join('; '); },
    set cookie(value) { written.push(value); }
  };
  vm.runInContext(SOURCE, vm.createContext({ window, document }));
  return {
    window, notice, watch, yes, no, opener, store, scripts, written, events,
    /** What was handed to Google's tag, as plain arrays. */
    calls: () => Array.from(window.dataLayer || [], (args) => [...args])
  };
}

test('first visit: the notice asks and nothing is loaded from Google', () => {
  const { notice, scripts, calls } = run();
  assert.equal(notice.hidden, false);
  assert.deepEqual(scripts, []);
  assert.deepEqual(calls(), []);
});

test('yes: the statistics start once, with everything about ads denied, and the answer is kept', () => {
  const { yes, notice, scripts, store, calls } = run();
  yes.click();
  yes.click();
  assert.deepEqual(scripts, [TAG]);
  assert.equal(notice.hidden, true);
  assert.equal(store['site-statistics'], 'yes');
  assert.deepEqual(calls().map((call) => call[0]), ['consent', 'js', 'config']);
  assert.deepEqual({ ...calls()[0][2] }, { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
  assert.equal(calls()[2][1], ID);
});

test('the answer holds on the next pages, without asking again', () => {
  const yes = run({ saved: 'yes' });
  assert.deepEqual([yes.notice.hidden, yes.scripts], [true, [TAG]]);
  const no = run({ saved: 'no' });
  assert.deepEqual([no.notice.hidden, no.scripts], [true, []]);
});

test('no after a yes, from the footer: the statistics stop, their cookies go and the focus returns', () => {
  const { opener, no, notice, store, window, written } = run({ saved: 'yes', cookies: ['_ga=1', '_ga_ABC=2', 'other=3'] });
  assert.equal(opener.parentElement.hidden, false);
  opener.click();
  assert.equal(notice.hidden, false);
  no.click();
  assert.equal(store['site-statistics'], 'no');
  assert.equal(window[`ga-disable-${ID}`], true);
  assert.deepEqual([...new Set(written.map((cookie) => cookie.split('=')[0]))], ['_ga', '_ga_ABC']);
  assert.ok(written.some((cookie) => cookie.includes(`domain=.${HOST}`)) && written.every((cookie) => cookie.includes('1970')));
  assert.equal(opener.focused, 1);
});

test('the notice waits out of sight while the hero\'s buttons are where it goes', () => {
  const { notice, watch, no, opener, events } = run({ hero: true });
  assert.equal(watch.rootMargin, '-492px 0px 0px 0px', 'from just above the notice down');
  watch.report(true);
  assert.ok(notice.classList.contains('is-waiting'));
  watch.report(false);
  assert.ok(!notice.classList.contains('is-waiting'));
  notice.offsetTop = 450;
  events.resize();
  assert.deepEqual([watch.rootMargin, notice.classList.contains('is-waiting')], ['-442px 0px 0px 0px', false], 'a resize moves the watch without a blink');
  no.click();
  assert.deepEqual([watch.on, notice.hidden, events.resize, events.load], [false, true, undefined, undefined]);
  opener.click();
  assert.deepEqual([watch.on, notice.hidden, notice.classList.contains('is-waiting')], [false, false, false], 'asked for from the footer, it always shows');
});

test('a booking is counted by its channel, without any detail, and only after a yes', () => {
  const booking = { detail: { channel: 'whatsapp', name: 'Ana' } };
  const yes = run({ saved: 'yes' });
  yes.events['booking:sent'](booking);
  assert.deepEqual(yes.calls().at(-1), ['event', 'booking_whatsapp']);
  yes.no.click();
  yes.events['booking:sent'](booking);
  assert.equal(yes.calls().filter((call) => call[0] === 'event').length, 1);
  const unanswered = run();
  unanswered.events['booking:sent'](booking);
  assert.deepEqual(unanswered.calls(), []);
});

test('the WhatsApp link with the booking is clicked outside the page, where Google Analytics cannot read it', () => {
  const links = [];
  const context = vm.createContext({
    document: {
      querySelectorAll: () => [],
      createElement: () => { const link = { clicks: 0, click() { this.clicks += 1; } }; links.push(link); return link; },
      get body() { throw new Error('the link must not be added to the page'); }
    }
  });
  context.window = context;
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets/js/whatsapp.js'), 'utf8'), context);
  context.SiteWhatsApp.open('Ana, 6');
  assert.deepEqual(links.map(({ href, target, rel, clicks }) => ({ href, target, rel, clicks })),
    [{ href: 'https://wa.me/18296277733?text=Ana%2C%206', target: '_blank', rel: 'noopener', clicks: 1 }]);
});

test('local previews never count as visits, and a browser without storage still works', () => {
  const local = run({ host: 'localhost' });
  local.yes.click();
  local.events['booking:sent']({ detail: { channel: 'email' } });
  assert.deepEqual([local.scripts, local.calls()], [[], []]);
  const blocked = run({ blocked: true });
  assert.equal(blocked.notice.hidden, false);
  blocked.yes.click();
  assert.deepEqual(blocked.scripts, [TAG]);
});

let outDir;
let files;
before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pce-analytics-'));
  ({ files } = await build({ root: ROOT, outDir }));
});
after(() => fs.rmSync(outDir, { recursive: true, force: true }));

test('every page carries the notice and the footer button, hidden, and no tag of Google', () => {
  assert.match(ID, /^G-[A-Z0-9]+$/);
  const pages = files.filter((file) => file.endsWith('.html') && file !== '404.html');
  assert.ok(pages.length >= 14);
  for (const file of pages) {
    const html = fs.readFileSync(path.join(outDir, file), 'utf8');
    assert.match(html, new RegExp(`<section class="consent"[^>]*data-id="${ID}" data-host="${HOST}"[^>]* hidden>`), file);
    assert.equal(html.match(/data-consent-answer="(yes|no)"/g)?.length, 2, file);
    assert.match(html.slice(html.indexOf('<footer')), /<span class="footer__link" hidden><button[^>]*data-consent-open/, file);
    assert.match(html, /assets\/js\/analytics\.js\?v=/, file);
    assert.doesNotMatch(html, /googletagmanager/, file);
  }
});

test('the privacy policy names the cookies of this property, in both languages', () => {
  for (const file of ['privacy/index.html', 'es/privacidad/index.html']) {
    const html = fs.readFileSync(path.join(outDir, file), 'utf8');
    assert.match(html, /<h2 id="visit-statistics"/, file);
    assert.ok(html.includes(`_ga_${ID.slice(2)}`), file);
  }
});
