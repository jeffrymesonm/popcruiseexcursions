/**
 * prices.test.mjs — Tests for the build-time price reader (tools/lib/prices.mjs), which must follow
 * the same rules as assets/js/prices.js. Run with: node --test "tools/test/*.test.mjs"
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parsePriceTables, minPrice, maxPrice, priceCount, scopePricing, formatUsd, fillPriceFrom, formTablesHtml,
  minWasPrice, wasPriceErrors
} from '../lib/prices.mjs';

const FIXTURE = `
<table class="prices" data-prices="falls" data-deposit-percent="50">
  <thead><tr><th scope="col" data-i18n="price.group">Grupo</th><th scope="col" data-option="zipline" data-i18n="price.zipline">Con zipline</th><th scope="col" data-option="basic" data-i18n="price.noZipline">Sin zipline</th></tr></thead>
  <tbody>
    <tr data-min="1" data-max="5"><th scope="row">1 a 5</th><td>US$100</td><td>US$75</td></tr>
    <tr data-min="15" data-max="50"><th scope="row">15 a 50</th><td>US$70</td><td>US$50</td></tr>
  </tbody>
</table>
<table class="prices" data-prices="boat-a" data-tour="boats" data-pricing="charter" data-deposit="400">
  <thead><tr><th scope="col">Grupo</th><th scope="col" data-option="basic" data-i18n="price.boat">Precio del barco</th></tr></thead>
  <tbody>
    <tr data-min="1" data-max="15" data-charge="flat"><th scope="row">1 <span data-i18n="price.to">a</span> 15</th><td>US$1,100</td></tr>
    <tr data-min="16" data-charge="extra"><th scope="row">Persona adicional</th><td>+US$30</td></tr>
  </tbody>
</table>
<table class="prices" data-prices="boat-b" data-tour="boats" data-pricing="charter">
  <thead><tr><th scope="col">Grupo</th><th scope="col" data-option="basic">Precio del barco</th></tr></thead>
  <tbody>
    <tr data-min="1" data-max="20" data-charge="flat"><th scope="row">1 a 20</th><td>US$900</td></tr>
  </tbody>
</table>
<table class="prices" data-prices="quads" data-pricing="vehicle" data-deposit-percent="50">
  <thead><tr><th scope="col" data-i18n="price.vehicle">Vehículo</th><th scope="col" data-min="1" data-max="2" data-i18n="price.v1">1 a 2 vehículos</th><th scope="col" data-min="3" data-i18n="price.v2">3 o más</th></tr></thead>
  <tbody>
    <tr data-option="atv" data-seats="1"><th scope="row"><span data-i18n="tours.buggy.atv">ATV sencillo</span> <span class="prices__seats" data-i18n="price.seats1">1 persona</span></th><td>US$90</td><td>US$75</td></tr>
    <tr data-option="buggy-family" data-seats="4"><th scope="row"><span data-i18n="tours.buggy.buggy-family">Buggy familiar</span> <span class="prices__seats" data-i18n="price.seats4">4 personas</span></th><td>US$160</td><td>US$140</td></tr>
  </tbody>
</table>`;

test('parsePriceTables reads ids, options, rows and deposits', () => {
  const tables = parsePriceTables(FIXTURE);
  assert.equal(tables.length, 4);
  const falls = tables.find((table) => table.id === 'falls');
  assert.deepEqual(falls.options, ['zipline', 'basic']);
  assert.deepEqual(falls.optionKeys, ['price.zipline', 'price.noZipline']);
  assert.equal(falls.pricing, 'person');
  assert.deepEqual(falls.rows[1].cells, [70, 50]);
  assert.equal(falls.depositPercent, 50);
  assert.equal(falls.deposit, null);
  const boat = tables.find((table) => table.id === 'boat-a');
  assert.equal(boat.deposit, 400);
  assert.equal(boat.depositPercent, null);
  assert.equal(boat.pricing, 'charter');
  assert.equal(boat.tour, 'boats');
  assert.equal(boat.rows[1].charge, 'extra');
  assert.equal(boat.rows[1].max, null);
});

test('minPrice follows prices.js', () => {
  const tables = parsePriceTables(FIXTURE);
  assert.equal(minPrice(tables, 'falls'), 50);
  assert.equal(minPrice(tables, 'boats'), 900);
  assert.equal(minPrice(tables, 'boat-a'), 1100);
  assert.equal(minPrice(tables, 'all'), 50);
  assert.equal(minPrice(tables, 'nope'), null);
});

test('maxPrice and priceCount', () => {
  const tables = parsePriceTables(FIXTURE);
  assert.equal(maxPrice(tables, 'falls'), 100);
  assert.equal(maxPrice(tables, 'boats'), 1100);
  assert.equal(priceCount(tables, 'falls'), 4);
});

test('formatUsd', () => {
  assert.equal(formatUsd(1250), 'US$1,250');
  assert.equal(formatUsd(12), 'US$12');
  assert.equal(formatUsd(17.5), 'US$17.50');
});

test('fillPriceFrom writes the lowest price and reports unknown scopes', () => {
  const tables = parsePriceTables(FIXTURE);
  const result = fillPriceFrom(
    '<span data-price-from="falls">US$999</span><strong data-price-from="boats">x</strong><span data-price-from="buggy">-</span>',
    tables
  );
  assert.ok(result.html.includes('<span data-price-from="falls">US$50</span>'), result.html);
  assert.ok(result.html.includes('<strong data-price-from="boats">US$900</strong>'), result.html);
  assert.ok(result.html.includes('<span data-price-from="buggy">-</span>'), result.html);
  assert.deepEqual(result.unknown, ['buggy']);
});

test('transfer tables are add-ons, never a "from" price', () => {
  const tables = parsePriceTables(`${FIXTURE}
<table class="prices" data-prices="boats-transfer" data-tour="boats" data-pricing="transfer">
  <thead><tr><th scope="col">Grupo</th><th scope="col" data-option="basic">Ida y vuelta</th></tr></thead>
  <tbody>
    <tr data-min="1" data-max="8"><th scope="row">1 a 8</th><td>US$160</td></tr>
    <tr data-min="29" data-max="45"><th scope="row">29 a 45</th><td>US$595</td></tr>
  </tbody>
</table>`);
  const transfer = tables.find((table) => table.id === 'boats-transfer');
  assert.equal(transfer.pricing, 'transfer');
  assert.deepEqual(transfer.rows.map((row) => row.cells[0]), [160, 595]);
  assert.equal(minPrice(tables, 'boats'), 900);
  assert.equal(maxPrice(tables, 'boats'), 1100);
  assert.equal(priceCount(tables, 'boats'), 2);
  assert.equal(minPrice(tables, 'all'), 50);
  assert.equal(minPrice(tables, 'boats-transfer'), null);
});

test('vehicle tables: rows are the options, columns are vehicle counts', () => {
  const quads = parsePriceTables(FIXTURE).find((table) => table.id === 'quads');
  assert.equal(quads.pricing, 'vehicle');
  assert.deepEqual(quads.options, ['atv', 'buggy-family']);
  assert.deepEqual(quads.optionKeys, ['tours.buggy.atv', 'tours.buggy.buggy-family']);
  assert.deepEqual(quads.columns, [{ min: 1, max: 2 }, { min: 3, max: null }]);
  assert.equal(quads.rows[1].option, 'buggy-family');
  assert.equal(quads.rows[1].seats, 4);
  assert.equal(quads.rows[1].nameKey, 'tours.buggy.buggy-family');
  assert.deepEqual(quads.rows[1].cells, [160, 140]);
  assert.equal(quads.depositPercent, 50);
});

test('vehicle prices count for their own scope, never for "all"', () => {
  const tables = parsePriceTables(FIXTURE);
  assert.equal(minPrice(tables, 'quads'), 75);
  assert.equal(maxPrice(tables, 'all'), 100);
  assert.equal(maxPrice(tables, 'quads'), 160);
  assert.equal(priceCount(tables, 'quads'), 4);
  assert.equal(minPrice(tables, 'all'), 50);
});

test('formTablesHtml keeps the per-person and vehicle tables only', () => {
  const ids = formTablesHtml(FIXTURE).map((html) => html.match(/data-prices="([^"]+)"/)[1]);
  assert.deepEqual(ids, ['falls', 'quads']);
});

test('scopePricing names what one price of a scope buys', () => {
  const tables = parsePriceTables(FIXTURE);
  assert.equal(scopePricing(tables, 'falls'), 'person');
  assert.equal(scopePricing(tables, 'boats'), 'charter');
  assert.equal(scopePricing(tables, 'quads'), 'vehicle');
  assert.equal(scopePricing(tables, 'all'), 'person');
  assert.equal(scopePricing(tables, 'nope'), null);
});

test('nameKey is the first data-i18n of the row header, on every kind of table', () => {
  const tables = parsePriceTables(FIXTURE);
  assert.equal(tables.find((table) => table.id === 'quads').rows[0].nameKey, 'tours.buggy.atv');
  assert.equal(tables.find((table) => table.id === 'boat-a').rows[0].nameKey, 'price.to');
  assert.equal(tables.find((table) => table.id === 'falls').rows[0].nameKey, null);
  assert.equal(tables.find((table) => table.id === 'falls').rows[0].option, null);
});

/** A per-person table and a boat on offer: the regular price crossed out before the price charged. */
const OFFER = `
<table class="prices" data-prices="falls" data-deposit-percent="50">
  <thead><tr><th scope="col">Grupo</th><th scope="col" data-option="zipline">Con zipline</th><th scope="col" data-option="basic">Sin zipline</th></tr></thead>
  <tbody>
    <tr data-min="1" data-max="5"><th scope="row">1 a 5</th><td><s>US$140</s> US$120</td><td><s>US$120</s> US$100</td></tr>
    <tr data-min="6" data-max="50"><th scope="row">6 a 50</th><td><s>US$75</s> US$70</td><td><s>US$55</s> US$50</td></tr>
  </tbody>
</table>
<table class="prices" data-prices="boat-a" data-tour="boats" data-pricing="charter" data-deposit="400">
  <thead><tr><th scope="col">Grupo</th><th scope="col" data-option="basic">Precio del barco</th></tr></thead>
  <tbody>
    <tr data-min="1" data-max="15" data-charge="flat"><th scope="row">1 a 15</th><td><s>US$1,000</s> US$900</td></tr>
    <tr data-min="16" data-charge="extra"><th scope="row">Persona adicional</th><td>+US$30</td></tr>
  </tbody>
</table>
<table class="prices" data-prices="city" data-deposit-percent="50">
  <thead><tr><th scope="col">Grupo</th><th scope="col" data-option="basic">Precio</th></tr></thead>
  <tbody><tr data-min="1" data-max="50"><th scope="row">1 a 50</th><td>US$12</td></tr></tbody>
</table>`;

test('a cell on offer charges the price outside the <s>, and keeps the crossed-out one apart', () => {
  const tables = parsePriceTables(OFFER);
  const falls = tables.find((table) => table.id === 'falls');
  assert.deepEqual(falls.rows[0].cells, [120, 100]);
  assert.deepEqual(falls.rows[0].was, [140, 120]);
  assert.deepEqual(tables.find((table) => table.id === 'boat-a').rows.map((row) => [row.cells, row.was]), [[[900], [1000]], [[30], [null]]]);
  assert.equal(minPrice(tables, 'falls'), 50);
  assert.equal(maxPrice(tables, 'falls'), 120);
  assert.equal(minPrice(tables, 'boats'), 900);
});

test('minWasPrice is the regular price of the "from" price, only when that one is on offer', () => {
  const tables = parsePriceTables(OFFER);
  assert.equal(minWasPrice(tables, 'falls'), 55);
  assert.equal(minWasPrice(tables, 'boats'), 1000);
  assert.equal(minWasPrice(tables, 'city'), null, 'not on offer');
  assert.equal(minWasPrice(tables, 'all'), null, 'the lowest price of all (city) is not on offer');
  assert.equal(minWasPrice(tables, 'nope'), null);
});

test('fillPriceFrom puts the crossed-out regular price before a "from" label on offer', () => {
  const tables = parsePriceTables(OFFER);
  const html = '<strong data-price-from="falls">?</strong> · <span data-price-from="city">?</span>';
  assert.equal(fillPriceFrom(html, tables).html,
    '<s class="price-was">US$55</s> <strong data-price-from="falls">US$50</strong> · <span data-price-from="city">US$12</span>');
});

test('wasPriceErrors lists regular prices that are not above the price charged', () => {
  assert.deepEqual(wasPriceErrors(parsePriceTables(OFFER)), []);
  const wrong = OFFER.replace('<s>US$55</s> US$50', '<s>US$50</s> US$50').replace('<s>US$75</s> US$70', '<s>US$60</s> US$70');
  assert.deepEqual(wasPriceErrors(parsePriceTables(wrong)), ['falls: US$60 → US$70', 'falls: US$50 → US$50']);
  // A wrong regular price is never shown.
  assert.equal(minWasPrice(parsePriceTables(wrong), 'falls'), null);
});

/** A per-person tour on offer, the combos' extra per person and a Can-Am route with a per-vehicle extra. */
const COMBO_FIXTURE = `
<table class="prices" data-prices="ride" data-deposit-percent="50">
  <thead><tr><th scope="col">Grupo</th><th scope="col" data-option="basic">Por persona</th></tr></thead>
  <tbody>
    <tr data-min="1" data-max="2"><th scope="row">1 a 2</th><td><s>US$100</s> US$85</td></tr>
    <tr data-min="3" data-max="50"><th scope="row">3 a 50</th><td><s>US$65</s> US$60</td></tr>
  </tbody>
</table>
<table class="prices" data-prices="combo" data-pricing="combo" data-deposit-percent="50">
  <thead><tr><th scope="col">Grupo</th><th scope="col" data-option="basic" data-i18n="combos.extraCol">Extra por persona</th></tr></thead>
  <tbody>
    <tr data-min="1" data-max="2"><th scope="row">1 a 2</th><td>+US$20</td></tr>
    <tr data-min="3" data-max="50"><th scope="row">3 a 50</th><td>+US$10</td></tr>
  </tbody>
</table>
<table class="prices" data-prices="canam-x" data-tour="canam" data-pricing="vehicle" data-deposit-percent="50">
  <thead><tr><th scope="col">Can-Am</th><th scope="col" data-min="1">Por Can-Am</th></tr></thead>
  <tbody>
    <tr data-option="route-x" data-seats="4"><th scope="row"><span data-i18n="combos.canam.vehicle">Can-Am</span></th><td>US$425</td></tr>
    <tr data-option="waterfall" data-charge="extra"><th scope="row"><span data-i18n="combos.waterfall">Cascada</span></th><td>+US$50</td></tr>
  </tbody>
</table>`;

test('combo tables are per-person add-ons: their own scope, never "all"', () => {
  const tables = parsePriceTables(COMBO_FIXTURE);
  assert.equal(minPrice(tables, 'all'), 60);
  assert.equal(minPrice(tables, 'combo'), 10);
  assert.equal(scopePricing(tables, 'combo'), 'combo');
});

test('a vehicle table keeps its extra rows out of its vehicles and prices', () => {
  const route = parsePriceTables(COMBO_FIXTURE).find((table) => table.id === 'canam-x');
  assert.deepEqual(route.options, ['route-x']);
  assert.deepEqual(route.optionKeys, ['combos.canam.vehicle']);
  assert.deepEqual(route.extras, [{ option: 'waterfall', nameKey: 'combos.waterfall', price: 50 }]);
  const tables = parsePriceTables(COMBO_FIXTURE);
  assert.deepEqual([minPrice(tables, 'canam-x'), maxPrice(tables, 'canam-x'), priceCount(tables, 'canam-x')], [425, 425, 1]);
  assert.deepEqual(parsePriceTables(FIXTURE).find((table) => table.id === 'quads').extras, []);
});

test('an "a+b" scope adds the lowest prices of its parts and never shows a crossed-out price', () => {
  const tables = parsePriceTables(COMBO_FIXTURE);
  assert.equal(minWasPrice(tables, 'ride'), 65);
  assert.equal(minPrice(tables, 'ride+combo'), 70);
  assert.equal(minWasPrice(tables, 'ride+combo'), null);
  assert.equal(minPrice(tables, 'ride+nope'), null);
});

test('fillPriceFrom fills an "a+b" label without <s> and reports an unknown part', () => {
  const tables = parsePriceTables(COMBO_FIXTURE);
  assert.equal(fillPriceFrom('<strong data-price-from="ride+combo">x</strong>', tables).html, '<strong data-price-from="ride+combo">US$70</strong>');
  assert.deepEqual(fillPriceFrom('<b data-price-from="ride+nope">x</b>', tables).unknown, ['ride+nope']);
});

test('combo and vehicle tables are copied for the booking form of other pages', () => {
  assert.equal(formTablesHtml(COMBO_FIXTURE).length, 3);
});

test('a data-price-plain label shows only the price charged, without the crossed-out regular price', () => {
  const tables = parsePriceTables(COMBO_FIXTURE);
  assert.equal(fillPriceFrom('<b data-price-from="ride">x</b>', tables).html, '<s class="price-was">US$65</s> <b data-price-from="ride">US$60</b>');
  assert.equal(fillPriceFrom('<b data-price-from="ride" data-price-plain>x</b>', tables).html, '<b data-price-from="ride" data-price-plain>US$60</b>');
});
