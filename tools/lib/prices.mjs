/**
 * prices.mjs — Reads the tour prices from the price tables of src/index.html (after its includes: the
 * boat and transport tables are in src/partials/boats.html) at build time.
 *
 * Same rules as assets/js/prices.js (which does the same in the browser):
 * - <table class="prices" data-prices="id"> is one tour (or one boat); th[data-option] names its
 *   price columns; each body row has data-min / data-max and one "US$…" cell per column;
 * - data-pricing="charter" tables (one per boat, grouped by data-tour) have a data-charge="flat"
 *   row (the whole boat) and a data-charge="extra" row (each extra person); extra rows are add-ons,
 *   never a "from" price;
 * - data-pricing="transfer" tables (the optional round-trip transport of the boats, one price per group
 *   size, and of the Can-Am tours, a data-charge="flat" row for the group plus an "extra" row per person above it) are
 *   add-ons too: they never count for "from" prices, price ranges or offers;
 * - data-pricing="vehicle" tables (Buggies & ATVs) are turned around: each body row is one vehicle
 *   (tr data-option = its id, data-seats = people per vehicle, its name in the first data-i18n of
 *   the row's <th>) and each priced column is a range of vehicles booked (th data-min / data-max in
 *   the header; no data-max = no limit). Their prices are per vehicle: they count for their own
 *   scope, never for "all". A vehicle-table row with data-charge="extra" (and data-option, no data-seats) is not
 *   a vehicle: it is an optional add-on charged per vehicle (the Can-Am waterfall), never a "from" price;
 * - data-pricing="combo" tables (the combos' extra per person, one price per group size, like a per-person
 *   table) are add-ons too: they count for their own scope, never for "all";
 * - the scope "all" means every per-person tour (charters, transfers, vehicles and combos excluded);
 * - a scope "a+b" (e.g. "horse+city+combo") is the sum of the lowest prices of its parts, never shown crossed out;
 * - a cell on offer puts its regular price first, crossed out: <td><s>US$140</s> US$120</td>. The price
 *   charged is the one outside the <s> (that is what "from" prices, offers and the booking form use); the
 *   <s> amount only goes on screen, before the "from" label of a scope whose lowest price is on offer.
 *   Remove the <s> to end the offer.
 * The build uses it to write the "from US$…" labels into the static HTML, the JSON-LD offers,
 * the price range of the business and llms.txt.
 */

/**
 * @typedef {{min: number|null, max: number|null, charge: 'flat'|'extra'|null, option: string|null,
 *   seats: number|null, nameKey: string|null, cells: Array<number|null>, was: Array<number|null>}} PriceRow
 *   cells are the prices charged; was is, cell by cell, the crossed-out regular price of a cell on offer
 *   (null when the cell is not on offer).
 *   option / seats are the row's data-option / data-seats (only vehicle rows carry them; null elsewhere).
 *   nameKey is read on every row: the first data-i18n key inside the row's first <th> (on the <th> itself
 *   or on a tag nested in it), null when it has none. On vehicle rows it names the vehicle; on other rows
 *   it is the row label ("price.g1" on per-person rows, "price.to" on "1 to 15" charter rows).
 * @typedef {{min: number|null, max: number|null}} PriceColumn - Range of vehicles a price column covers.
 * @typedef {{option: string|null, nameKey: string|null, price: number|null}} VehicleExtra - An optional add-on
 *   charged per vehicle: a vehicle-table row with data-charge="extra" (its data-option, the first data-i18n key of
 *   its <th>, its price).
 * @typedef {{id: string, tour: string|null, pricing: 'person'|'charter'|'transfer'|'vehicle'|'combo', deposit: number|null,
 *   depositPercent: number|null, options: string[], optionKeys: Array<string|null>, columns: PriceColumn[],
 *   extras: VehicleExtra[], rows: PriceRow[]}} PriceTable
 *   options / optionKeys are the price columns (th data-option) of every table except vehicle ones, where
 *   they are the vehicle rows (extra rows left out). columns and extras are only filled for vehicle tables.
 */

/** data-pricing values other than the default per-person model. */
const PRICING_MODELS = ['charter', 'transfer', 'vehicle', 'combo'];

/** <table … class="prices" …>…</table> — 1 = opening tag attributes, 2 = contents. */
const TABLE = /<table\b([^>]*\bclass="prices"[^>]*)>([\s\S]*?)<\/table>/g;

/** <s>…</s> in a price cell: the regular price, crossed out, of a cell on offer — 1 = its contents. */
const WAS = /<s\b[^>]*>([\s\S]*?)<\/s>/;

/** <tag … data-price-from="scope" …>text</tag> — 1 = tag, 2 = attributes, 3 = scope, 5 = closing tag. */
const PRICE_FROM = /<([a-zA-Z][a-zA-Z0-9]*)\b([^>]*\sdata-price-from="([^"]+)"[^>]*)>([^<]*)(<\/\1\s*>)/g;

/**
 * Reads one attribute from a tag's attribute string.
 * @param {string} attrs - Attribute string of an opening tag.
 * @param {string} name - Attribute name.
 * @returns {string|null} The value, or null when absent.
 */
function attribute(attrs, name) {
  const match = attrs.match(new RegExp(`\\s${name}="([^"]*)"`));
  return match ? match[1] : null;
}

/**
 * Parses a whole-number attribute (data-min / data-max).
 * @param {string} attrs - Attribute string of a row.
 * @param {string} name - Attribute name.
 * @returns {number|null} The number, or null when absent or not a number.
 */
function wholeNumber(attrs, name) {
  const value = parseInt(attribute(attrs, name), 10);
  return Number.isFinite(value) ? value : null;
}

/**
 * Reads an amount such as "US$100", "US$1,000" or "+US$25" (tags and symbols are ignored).
 * @param {string} markup - HTML holding one amount.
 * @returns {number|null} The amount in USD, or null when there is no number.
 */
function parseAmount(markup) {
  const amount = parseFloat(markup.replace(/<[^>]*>/g, '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(amount) ? amount : null;
}

/**
 * Price charged by a cell: its amount outside the crossed-out regular price, if it has one.
 * @param {string} cell - Inner HTML of a <td>, e.g. "US$120" or "<s>US$140</s> US$120".
 * @returns {number|null} The amount in USD, or null when the cell has no number.
 */
function parseCell(cell) {
  return parseAmount(cell.replace(new RegExp(WAS.source, 'g'), ''));
}

/**
 * Regular price of a cell on offer (the amount in its <s>).
 * @param {string} cell - Inner HTML of a <td>.
 * @returns {number|null} The amount in USD, or null when the cell is not on offer.
 */
function parseWas(cell) {
  const match = cell.match(WAS);
  return match ? parseAmount(match[1]) : null;
}

/**
 * Reads every price table of a page.
 * @param {string} html - Page or template markup.
 * @returns {PriceTable[]} The tables, in document order.
 */
export function parsePriceTables(html) {
  return [...html.matchAll(TABLE)].map(([, attrs, body]) => {
    const head = (body.match(/<thead\b[^>]*>([\s\S]*?)<\/thead>/) || [, ''])[1];
    const rowsHtml = (body.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/) || [, ''])[1];
    const pricing = PRICING_MODELS.includes(attribute(attrs, 'data-pricing')) ? attribute(attrs, 'data-pricing') : 'person';
    const deposit = parseFloat(attribute(attrs, 'data-deposit'));
    const depositPercent = parseFloat(attribute(attrs, 'data-deposit-percent'));
    const rows = [...rowsHtml.matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/g)].map(([, rowAttrs, rowHtml]) => ({
      min: wholeNumber(rowAttrs, 'data-min'),
      max: wholeNumber(rowAttrs, 'data-max'),
      charge: attribute(rowAttrs, 'data-charge'),
      option: attribute(rowAttrs, 'data-option'),
      seats: wholeNumber(rowAttrs, 'data-seats'),
      nameKey: attribute((rowHtml.match(/<th\b[\s\S]*?<\/th>/) || [''])[0], 'data-i18n'),
      cells: [...rowHtml.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((match) => parseCell(match[1])),
      was: [...rowHtml.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((match) => parseWas(match[1]))
    }));
    // Vehicle tables are turned around: their options are the rows and their header cells are vehicle counts.
    // Their data-charge="extra" rows are per-vehicle add-ons, not vehicles.
    const isVehicle = pricing === 'vehicle';
    const vehicles = rows.filter((row) => row.charge !== 'extra');
    const optionCells = [...head.matchAll(/<th\b([^>]*\sdata-option="[^"]+"[^>]*)>/g)].map((match) => match[1]);
    const columnCells = [...head.matchAll(/<th\b([^>]*\sdata-min="[^"]+"[^>]*)>/g)].map((match) => match[1]);
    return {
      id: attribute(attrs, 'data-prices'),
      tour: attribute(attrs, 'data-tour'),
      pricing,
      deposit: Number.isFinite(deposit) && deposit > 0 ? deposit : null,
      depositPercent: Number.isFinite(depositPercent) && depositPercent > 0 ? depositPercent : null,
      options: isVehicle ? vehicles.map((row) => row.option) : optionCells.map((cellAttrs) => attribute(cellAttrs, 'data-option')),
      optionKeys: isVehicle ? vehicles.map((row) => row.nameKey) : optionCells.map((cellAttrs) => attribute(cellAttrs, 'data-i18n')),
      columns: isVehicle
        ? columnCells.map((cellAttrs) => ({ min: wholeNumber(cellAttrs, 'data-min'), max: wholeNumber(cellAttrs, 'data-max') }))
        : [],
      extras: isVehicle
        ? rows.filter((row) => row.charge === 'extra').map((row) => ({ option: row.option, nameKey: row.nameKey, price: row.cells[0] }))
        : [],
      rows
    };
  });
}

/**
 * Markup of every price table of a page except the boats' (their charter tables and their transport), exactly
 * as written. The build copies them, hidden, into pages that have the booking form but not the tour
 * cards (the catamaran page, which already has the boat tables), so the form can price every tour there too.
 * @param {string} html - Page or template markup.
 * @returns {string[]} One "<table …>…</table>" string per table, in document order.
 */
export function formTablesHtml(html) {
  const found = [...html.matchAll(TABLE)];
  const isCharter = ([, attrs]) => attribute(attrs, 'data-pricing') === 'charter';
  const boatTours = new Set(found.filter(isCharter).map(([, attrs]) => attribute(attrs, 'data-tour')));
  return found
    .filter((match) => !isCharter(match) && !(attribute(match[1], 'data-tour') && boatTours.has(attribute(match[1], 'data-tour'))))
    .map(([table]) => table);
}

/**
 * Tables a scope can be booked with (transfer tables are add-ons, never part of a scope).
 * @param {PriceTable[]} tables - Parsed tables.
 * @param {string} scope - Table id (data-prices), group (data-tour) or "all" (per-person tours only).
 * @returns {PriceTable[]} The tables, in document order.
 */
function scopeTables(tables, scope) {
  return scope === 'all'
    ? tables.filter((table) => table.pricing === 'person')
    : tables.filter((table) => table.pricing !== 'transfer' && (table.id === scope || table.tour === scope));
}

/**
 * Cells a scope can be booked at: every priced cell of its non-extra rows.
 * @param {PriceTable[]} tables - Parsed tables.
 * @param {string} scope - Table id (data-prices), group (data-tour) or "all" (per-person tours only).
 * @returns {Array<{price: number, was: number|null}>} Price charged and regular price (null when not
 *   on offer) of each cell, in table order.
 */
function scopeCells(tables, scope) {
  return scopeTables(tables, scope).flatMap((table) => table.rows
    .filter((row) => row.charge !== 'extra')
    .flatMap((row) => row.cells
      .map((price, index) => ({ price, was: row.was[index] }))
      .filter((cell) => cell.price !== null)));
}

/**
 * Prices a scope can be booked at: every cell of its non-extra rows.
 * @param {PriceTable[]} tables - Parsed tables.
 * @param {string} scope - Table id (data-prices), group (data-tour) or "all" (per-person tours only).
 * @returns {number[]} The amounts, in table order.
 */
function scopePrices(tables, scope) {
  return scopeCells(tables, scope).map((cell) => cell.price);
}

/**
 * Lowest bookable price of a scope (the "from" price). A scope "a+b" adds the lowest prices of its parts (a
 * horseback combo: the cheapest ride plus the lowest extra per person).
 * @param {PriceTable[]} tables - Parsed tables.
 * @param {string} scope - Table id, data-tour group, "all", or parts joined by "+".
 * @returns {number|null} USD, or null when the scope (or any of its parts) has no price.
 */
export function minPrice(tables, scope) {
  if (scope.includes('+')) {
    const parts = scope.split('+').map((part) => minPrice(tables, part));
    return parts.includes(null) ? null : parts.reduce((sum, amount) => sum + amount, 0);
  }
  const prices = scopePrices(tables, scope);
  return prices.length ? Math.min(...prices) : null;
}

/**
 * Regular price of the lowest bookable price of a scope, when that price is on offer: the crossed-out
 * amount shown before its "from" label. An "a+b" scope never has one (the combos show no offer).
 * @param {PriceTable[]} tables - Parsed tables.
 * @param {string} scope - Table id, data-tour group, "all", or parts joined by "+".
 * @returns {number|null} USD, or null when the "from" price is not on offer (or the scope has no price).
 */
export function minWasPrice(tables, scope) {
  if (scope.includes('+')) return null;
  const low = minPrice(tables, scope);
  const offers = scopeCells(tables, scope)
    .filter((cell) => cell.price === low && cell.was !== null && cell.was > cell.price)
    .map((cell) => cell.was);
  return offers.length ? Math.min(...offers) : null;
}

/**
 * Cells whose crossed-out regular price is not above the price charged (an editing mistake: the offer
 * would show a "discount" that is none).
 * @param {PriceTable[]} tables - Parsed tables.
 * @returns {string[]} One "table id: US$was → US$price" entry per wrong cell, in table order.
 */
export function wasPriceErrors(tables) {
  return tables.flatMap((table) => table.rows.flatMap((row) => row.cells
    .map((price, index) => ({ price, was: row.was[index] }))
    .filter((cell) => cell.was !== null && !(cell.price !== null && cell.was > cell.price))
    .map((cell) => `${table.id}: ${cell.was === null ? '' : formatUsd(cell.was)} → ${cell.price === null ? 'no price' : formatUsd(cell.price)}`)));
}

/**
 * Highest bookable price of a scope (the top of an AggregateOffer).
 * @param {PriceTable[]} tables - Parsed tables.
 * @param {string} scope - Table id, data-tour group or "all".
 * @returns {number|null} USD, or null when the scope has no price.
 */
export function maxPrice(tables, scope) {
  const prices = scopePrices(tables, scope);
  return prices.length ? Math.max(...prices) : null;
}

/**
 * Number of bookable prices in a scope (AggregateOffer.offerCount).
 * @param {PriceTable[]} tables - Parsed tables.
 * @param {string} scope - Table id, data-tour group or "all".
 * @returns {number} Count of priced cells in non-extra rows.
 */
export function priceCount(tables, scope) {
  return scopePrices(tables, scope).length;
}

/**
 * Pricing model of a scope (what one of its prices buys: a person, a whole boat, a vehicle).
 * @param {PriceTable[]} tables - Parsed tables.
 * @param {string} scope - Table id, data-tour group or "all".
 * @returns {'person'|'charter'|'vehicle'|'combo'|null} The model its bookable tables share, or null when the
 *   scope has no table or mixes models.
 */
export function scopePricing(tables, scope) {
  const models = new Set(scopeTables(tables, scope).map((table) => table.pricing));
  return models.size === 1 ? [...models][0] : null;
}

/**
 * Formats a USD amount the way the tables do (same rule as format() in assets/js/prices.js).
 * @param {number} amount - Amount in USD.
 * @returns {string} E.g. "US$1,250", or "US$17.50" when there are cents.
 */
export function formatUsd(amount) {
  const decimals = amount % 1 === 0 ? 0 : 2;
  return `US$${amount.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

/**
 * Writes the "from" price of every [data-price-from] element into the markup, so the static HTML
 * shows the right price without JavaScript. When that price is on offer, its regular price goes right
 * before the element, crossed out: <s class="price-was">US$55</s> <strong data-price-from…>US$50</strong>,
 * unless the element carries data-price-plain (the combo cards show no offer).
 * @param {string} html - Page markup.
 * @param {PriceTable[]} tables - Parsed tables (from src/index.html).
 * @returns {{html: string, unknown: string[]}} Filled markup, and the scopes without a price (sorted, unique).
 */
export function fillPriceFrom(html, tables) {
  const unknown = new Set();
  const output = html.replace(PRICE_FROM, (match, tag, attrs, scope, text, closing) => {
    const amount = minPrice(tables, scope);
    if (amount === null) {
      unknown.add(scope);
      return match;
    }
    const filled = `<${tag}${attrs}>${formatUsd(amount)}${closing}`;
    const was = /\sdata-price-plain\b/.test(attrs) ? null : minWasPrice(tables, scope);
    return was === null ? filled : `<s class="price-was">${formatUsd(was)}</s> ${filled}`;
  });
  return { html: output, unknown: [...unknown].sort() };
}
