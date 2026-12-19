/**
 * prices-browser.test.mjs — Tests for the per-vehicle and combo arithmetic of the browser price reader
 * (assets/js/prices.js): how many vehicles a group books, which price column applies and what a combo adds. The
 * script runs in a sandbox with an empty document; the prices come from the real buggy and Can-Am tables of
 * src/index.html and src/partials/combos.html, read by the build reader, so both readers are checked against the
 * same tables.
 * Run with: node --test "tools/test/*.test.mjs"
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { parsePriceTables, formTablesHtml } from '../lib/prices.mjs';
import { fakeDocument } from './fake-dom.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * Loads assets/js/prices.js in a sandbox and returns what it exposes.
 * @returns {object} window.SitePrices of the sandbox.
 */
function loadSitePrices() {
  const script = fs.readFileSync(path.join(ROOT, 'assets/js/prices.js'), 'utf8');
  const context = vm.createContext({
    document: { querySelector: () => null, querySelectorAll: () => [] }
  });
  context.window = context;
  vm.runInContext(script, context);
  return context.SitePrices;
}

/**
 * The real price tables: src/index.html plus the combos partial (its Can-Am and combo tables; the raw template
 * only names it in an {{include}}).
 * @returns {Array<object>} Parsed tables (tools/lib/prices.mjs).
 */
function realTables() {
  const html = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8')
    + fs.readFileSync(path.join(ROOT, 'src/partials/canam.html'), 'utf8')
    + fs.readFileSync(path.join(ROOT, 'src/partials/combos.html'), 'utf8');
  return parsePriceTables(html);
}

/**
 * Quotes one vehicle of a real vehicle table with the browser arithmetic.
 * @param {number} people - Group size.
 * @param {string} tableId - Vehicle table id, e.g. "buggy" or "canam-b".
 * @param {string} vehicle - Row id, e.g. "buggy".
 * @returns {{total: number, perVehicle: number, vehicles: number}|null} The quote (main fields), or null.
 */
function quoteVehicle(people, tableId, vehicle) {
  const table = realTables().find((candidate) => candidate.id === tableId);
  const row = table.rows.find((candidate) => candidate.option === vehicle);
  const result = loadSitePrices().vehicleTotal(people, row.seats, table.columns, row.cells);
  return result && { total: result.total, perVehicle: result.perVehicle, vehicles: result.vehicles };
}

test('one vehicle per seat count, at the 1-to-2-vehicles price', () => {
  assert.deepEqual(quoteVehicle(1, 'buggy', 'atv'), { total: 90, perVehicle: 90, vehicles: 1 });
  assert.deepEqual(quoteVehicle(2, 'buggy', 'atv-double'), { total: 100, perVehicle: 100, vehicles: 1 });
  assert.deepEqual(quoteVehicle(4, 'buggy', 'buggy-family'), { total: 160, perVehicle: 160, vehicles: 1 });
});

test('a group that needs more vehicles rounds up and keeps the 1-to-2 price until 3 vehicles', () => {
  assert.deepEqual(quoteVehicle(3, 'buggy', 'atv-double'), { total: 200, perVehicle: 100, vehicles: 2 });
  assert.deepEqual(quoteVehicle(4, 'buggy', 'buggy'), { total: 240, perVehicle: 120, vehicles: 2 });
});

test('3 vehicles or more use the "3 or more" price, with no upper limit', () => {
  assert.deepEqual(quoteVehicle(5, 'buggy', 'buggy'), { total: 300, perVehicle: 100, vehicles: 3 });
  assert.deepEqual(quoteVehicle(9, 'buggy', 'buggy-family'), { total: 420, perVehicle: 140, vehicles: 3 });
  assert.deepEqual(quoteVehicle(50, 'buggy', 'atv'), { total: 3750, perVehicle: 75, vehicles: 50 });
});

test('a cell on offer is read at the price outside its crossed-out <s>', () => {
  const prices = loadSitePrices();
  const node = (nodeName, textContent) => ({ nodeName, textContent });
  assert.equal(prices.parseCell({ childNodes: [node('S', 'US$1,000'), node('#text', ' US$900')] }), 900);
  assert.equal(prices.parseCell({ childNodes: [node('#text', '+US$30')] }), 30);
  assert.equal(prices.parseCell({ childNodes: [node('S', 'US$40')] }), null, 'only a crossed-out price: no price');
  assert.equal(prices.parseCell(null), null);
});

test('no quote without seats, without a covering column or without a price', () => {
  const prices = loadSitePrices();
  const columns = [{ min: 1, max: 2 }, { min: 3, max: null }];
  assert.equal(prices.vehicleTotal(2, 0, columns, [90, 75]), null);
  assert.equal(prices.vehicleTotal(5, 1, [{ min: 1, max: 2 }], [90]), null);
  assert.equal(prices.vehicleTotal(1, 1, columns, [null, 75]), null);
});

test('a combo adds both tours and the extra per person', () => {
  const prices = loadSitePrices();
  const buggies = { total: 240, perPerson: null, perVehicle: 120, vehicles: 2, seats: 2 };
  assert.deepEqual({ ...prices.comboTotal(buggies, { total: 60, perPerson: 20 }, 15, 3) },
    { total: 345, basePerPerson: null, secondPerPerson: 20, extraPerPerson: 15, perPerson: null, perVehicle: 120, vehicles: 2, seats: 2 });
  assert.deepEqual({ ...prices.comboTotal({ total: 170, perPerson: 85 }, { total: 60, perPerson: 30 }, 20, 2) },
    { total: 270, basePerPerson: 85, secondPerPerson: 30, extraPerPerson: 20, perPerson: 135, perVehicle: null, vehicles: null, seats: null });
});

test('no combo price without the price of both tours and the extra', () => {
  const prices = loadSitePrices();
  const horse = { total: 170, perPerson: 85 };
  const city = { total: 60, perPerson: 30 };
  assert.equal(prices.comboTotal(null, city, 20, 2), null);
  assert.equal(prices.comboTotal(horse, null, 20, 2), null);
  assert.equal(prices.comboTotal(horse, city, null, 2), null);
});

test('a per-vehicle extra (the Can-Am waterfall) is charged once per vehicle, on a copy of the quote', () => {
  const prices = loadSitePrices();
  const canAms = { total: 850, perPerson: null, perVehicle: 425, vehicles: 2, seats: 4 };
  assert.deepEqual({ ...prices.withVehicleExtra(canAms, 50) },
    { total: 950, perPerson: null, perVehicle: 425, vehicles: 2, seats: 4, addonPerVehicle: 50 });
  assert.equal(canAms.total, 850, 'the quote itself is left alone');
  assert.equal(prices.withVehicleExtra(null, 50), null);
});

test('Can-Am routes: one Can-Am per 4 people, at the route price', () => {
  assert.deepEqual(quoteVehicle(4, 'canam-b', 'route-b'), { total: 275, perVehicle: 275, vehicles: 1 });
  assert.deepEqual(quoteVehicle(5, 'canam-b', 'route-b'), { total: 550, perVehicle: 275, vehicles: 2 });
  assert.deepEqual(quoteVehicle(9, 'canam-b', 'route-b'), { total: 825, perVehicle: 275, vehicles: 3 });
  assert.deepEqual(quoteVehicle(6, 'canam-e', 'route-e'), { total: 850, perVehicle: 425, vehicles: 2 });
  assert.deepEqual(quoteVehicle(4, 'canam-a', 'route-a'), { total: 275, perVehicle: 275, vehicles: 1 });
  assert.deepEqual(quoteVehicle(8, 'canam-d', 'route-d'), { total: 850, perVehicle: 425, vehicles: 2 });
});

test('the real combo table: extra per person by group size, and the Route E waterfall', () => {
  const tables = realTables();
  const combo = tables.find((table) => table.id === 'combo');
  assert.deepEqual(combo.rows.map((row) => [row.min, row.max, row.cells[0]]), [[1, 2, 20], [3, 5, 15], [6, 14, 12], [15, 50, 10]]);
  assert.deepEqual(tables.find((table) => table.id === 'canam-e').extras.map((extra) => extra.price), [50]);
  assert.deepEqual(tables.find((table) => table.id === 'canam-c').rows.map((row) => row.cells[0]), [375]);
});

/**
 * Loads assets/js/prices.js against a fake document holding the real per-person, vehicle and combo tables
 * (src/index.html and the combos partial), so its DOM rules are tested, not only its arithmetic.
 * @returns {object} window.SitePrices of the sandbox.
 */
function loadSitePricesOnRealTables() {
  const html = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8')
    + fs.readFileSync(path.join(ROOT, 'src/partials/canam.html'), 'utf8')
    + fs.readFileSync(path.join(ROOT, 'src/partials/combos.html'), 'utf8');
  const script = fs.readFileSync(path.join(ROOT, 'assets/js/prices.js'), 'utf8');
  const context = vm.createContext({ document: fakeDocument(formTablesHtml(html).join('\n')) });
  context.window = context;
  vm.runInContext(script, context);
  return context.SitePrices;
}

test('the real combos: 2 people in one buggy with the City Tour pay US$220, and every group size adds both tours and its extra', () => {
  const prices = loadSitePricesOnRealTables();
  const total = (people, base, option, second) => {
    const extra = prices.quote('combo', people, 'basic').perPerson;
    return prices.comboTotal(prices.quote(base, people, option), prices.quote(second, people, 'basic'), extra, people).total;
  };
  assert.equal(total(2, 'buggy', 'buggy', 'city'), 120 + 2 * 30 + 2 * 20);
  assert.equal(total(4, 'buggy', 'buggy-family', 'beach'), 160 + 4 * 30 + 4 * 15);
  assert.equal(total(6, 'horse', 'basic', 'city'), 6 * (65 + 15 + 12));
  assert.equal(total(20, 'horse', 'basic', 'beach'), 20 * (60 + 15 + 10));
});

test('in the page, "all" leaves the combo extra out and "a+b" adds the lowest prices', () => {
  const prices = loadSitePricesOnRealTables();
  assert.equal(prices.minPrice('all'), 12);
  assert.equal(prices.minPrice('combo'), 10);
  assert.equal(prices.minPrice('horse+city+combo'), 82);
  assert.equal(prices.minPrice('horse+nope'), null);
});

test('in the page, a Can-Am table offers its route, not its extra row, and prices the extra per vehicle', () => {
  const prices = loadSitePricesOnRealTables();
  assert.deepEqual([...prices.options('canam-e')], ['route-e']);
  assert.deepEqual([...prices.options('buggy')], ['atv', 'atv-double', 'buggy', 'buggy-family']);
  assert.deepEqual({ ...prices.vehicleExtra('canam-e') }, { id: 'waterfall', price: 50 });
  assert.equal(prices.vehicleExtra('buggy'), null);
  assert.equal(prices.vehicleExtra('horse'), null);
  assert.equal(prices.quote('canam-e', 6, 'waterfall'), null);
  const quote = prices.quote('canam-e', 6, 'route-e');
  assert.deepEqual([quote.total, quote.vehicles], [850, 2]);
});

test('Can-Am transport: US$125 for a group of up to 8, then US$25 more per person; no other tour sells one here', () => {
  const prices = loadSitePricesOnRealTables();
  assert.deepEqual([1, 8, 9, 10, 50].map((people) => prices.transfer('canam', people)), [125, 125, 150, 175, 1175]);
  assert.equal(prices.hasTransfer('canam'), true);
  for (const tour of ['horse', 'buggy', 'combo', 'catamaran']) {
    assert.equal(prices.hasTransfer(tour), false, tour);
    assert.equal(prices.transfer(tour, 4), null, tour);
  }
  assert.equal(prices.minPrice('canam'), 275, 'never the "from" price');
});

test('boat transport keeps its own price per group size, up to 45 people, next to the Can-Am one', () => {
  const html = ['canam.html', 'boats.html'].map((name) => fs.readFileSync(path.join(ROOT, 'src/partials', name), 'utf8')).join('');
  const context = vm.createContext({ document: fakeDocument([...html.matchAll(/<table[\s\S]*?<\/table>/g)].map(([table]) => table).join('\n')) });
  context.window = context;
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets/js/prices.js'), 'utf8'), context);
  const prices = context.SitePrices;
  assert.deepEqual([1, 8, 9, 16, 28, 45, 46].map((people) => prices.transfer('catamaran', people)), [160, 160, 195, 300, 375, 595, null]);
  assert.equal(prices.transferMax('catamaran'), 45);
  assert.equal(prices.transfer('canam', 9), 150);
});
