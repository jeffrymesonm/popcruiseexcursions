/**
 * prices.js — Reads the tour prices from the price tables on the page (source: src/index.html; the build applies the same rules).
 *
 * The tables (<table data-prices="tourId">) are the single source of prices:
 * - each <th data-option="…"> in the header names a price column ("zipline", "basic"…);
 * - each body row has data-min / data-max (group size, people) and one "US$…" cell per column.
 * Two pricing models:
 * - per person (default): the row covering the group size gives the price each person pays;
 * - charter (data-pricing="charter", one table per boat): the row with data-charge="flat" is the
 *   price of the whole boat for up to its data-max people, and the row with data-charge="extra" is
 *   what each person above that adds, with no upper limit unless the extra row has a data-max
 *   (no extra row: no extras).
 * Boat tables are named data-prices="boat-<id>" and grouped with data-tour="catamaran"; their
 * data-deposit attribute is the deposit (USD) that books the boat. Per-person tables carry
 * data-deposit-percent instead: the share of the group's total that books the tour.
 * A tour's optional round-trip transport is one more table, data-pricing="transfer" with that tour's data-tour: an
 * add-on that booking.js adds, never a "from" price. The boats' has one price for the whole group per size range; the
 * Can-Am's is written like a charter table (a data-charge="flat" row for the group up to its data-max, plus a
 * data-charge="extra" row per person above that).
 * Buggies & ATVs use data-pricing="vehicle", a table turned around: one body row per vehicle
 * (tr data-option = its id, data-seats = people it carries) and one price column per range of
 * vehicles booked (thead th data-min / data-max; no data-max = no limit). A group books
 * ceil(people / seats) vehicles of one kind and pays that many times the price of its column.
 * Vehicle prices are per vehicle, so they never count for the per-person "all" scope. A vehicle-table row with
 * data-charge="extra" is not a vehicle but an optional add-on charged per vehicle (the Can-Am waterfall,
 * vehicleExtra()); it is never a "from" price.
 * The combos' extra per person is one more table, data-pricing="combo" (one price per person per group size, read
 * like a per-person table): a combo costs its two tours (vehicles or a per-person tour, and a per-person tour) plus
 * that extra (comboTotal()).
 * It counts for its own scope, never for "all".
 * A cell on offer puts its regular price first, crossed out (<td><s>US$140</s> US$120</td>): only the
 * amount outside the <s> is charged. The build writes the crossed-out "from" prices; this script leaves them.
 * This script fills every [data-price-from="id"] (a table id, a data-tour group, "all" for per-person tours
 * only, or parts joined by "+", which adds their lowest prices) with the lowest price, and exposes
 * window.SitePrices for booking.js.
 * Edit a price in its table and the "from" labels, the hero card and the booking estimate follow.
 */
(function () {
  'use strict';

  /** Rows of a vehicle table that are vehicles (data-charge="extra" rows are per-vehicle add-ons). */
  var VEHICLE_ROWS = 'tbody tr[data-option]:not([data-charge="extra"])';

  /**
   * Finds the price table of a tour.
   * @param {string} tourId - Value of data-prices, e.g. "damajagua".
   * @returns {HTMLTableElement|null} The table, or null for tours priced on request.
   */
  function table(tourId) {
    return document.querySelector('table[data-prices="' + tourId + '"]');
  }

  /**
   * Checks whether a table prices per vehicle (Buggies & ATVs).
   * @param {HTMLTableElement} element - Price table.
   * @returns {boolean} True for data-pricing="vehicle".
   */
  function isVehicleTable(element) {
    return element.getAttribute('data-pricing') === 'vehicle';
  }

  /**
   * Lists the bookable options of a tour, in table order: its price columns, or its vehicles (rows)
   * for a vehicle table.
   * @param {string} tourId - Tour id.
   * @returns {Array<string>} Option names such as ["zipline", "basic"] or ["atv", "buggy"]; empty when on request.
   */
  function options(tourId) {
    var element = table(tourId);
    if (!element) return [];
    var selector = isVehicleTable(element) ? VEHICLE_ROWS : 'thead th[data-option]';
    return Array.prototype.map.call(element.querySelectorAll(selector), function (cell) {
      return cell.getAttribute('data-option');
    });
  }

  /**
   * Parses a price cell such as "US$100", "US$1,000" or "+US$25". A crossed-out regular price
   * (<s>US$140</s> US$120, a cell on offer) is skipped: the price charged is the other one.
   * @param {HTMLTableCellElement|null} cell - Body cell.
   * @returns {number|null} The amount in USD, or null if the cell is missing or has no number.
   */
  function parseCell(cell) {
    if (!cell) return null;
    var text = '';
    Array.prototype.forEach.call(cell.childNodes || [], function (node) {
      if (node.nodeName !== 'S') text += node.textContent || '';
    });
    var amount = parseFloat(text.replace(/[^0-9.]/g, ''));
    return isFinite(amount) ? amount : null;
  }

  /**
   * Reads a whole-number row attribute (data-min / data-max).
   * @param {HTMLTableRowElement} row - Body row.
   * @param {string} name - Attribute name.
   * @returns {number} The value, or NaN when missing.
   */
  function rowNumber(row, name) {
    return parseInt(row.getAttribute(name), 10);
  }

  /**
   * Price per person for a group, on a per-person table.
   * @param {HTMLTableElement} element - Price table.
   * @param {number} people - Group size.
   * @param {string} option - Column name (falls back to the first column if unknown).
   * @returns {number|null} USD per person, or null when no row covers that group size.
   */
  function perPersonPrice(element, people, option) {
    var column = Math.max(0, options(element.getAttribute('data-prices')).indexOf(option));
    var rows = element.querySelectorAll('tbody tr[data-min][data-max]');
    for (var i = 0; i < rows.length; i += 1) {
      if (people >= rowNumber(rows[i], 'data-min') && people <= rowNumber(rows[i], 'data-max')) {
        return parseCell(rows[i].querySelectorAll('td')[column]);
      }
    }
    return null;
  }

  /**
   * Total for a group on a charter table: the boat price, plus the extra-person price for
   * everyone above the people the boat price covers. An extra row without data-max has no limit.
   * @param {HTMLTableElement} element - Price table with data-pricing="charter".
   * @param {number} people - Group size.
   * @returns {{total: number, perPerson: null, base: number, included: number, extraCount: number, extraPrice: number}|null}
   *   The breakdown, or null when the group is larger than the table allows.
   */
  function charterQuote(element, people) {
    var flatRow = element.querySelector('tbody tr[data-charge="flat"]');
    if (!flatRow) return null;
    var base = parseCell(flatRow.querySelector('td'));
    var included = rowNumber(flatRow, 'data-max');
    if (base === null || isNaN(included)) return null;
    if (people <= included) {
      return { total: base, perPerson: null, base: base, included: included, extraCount: 0, extraPrice: 0 };
    }

    var extraRow = element.querySelector('tbody tr[data-charge="extra"]');
    if (!extraRow) return null;
    var extraMax = rowNumber(extraRow, 'data-max');
    if (!isNaN(extraMax) && people > extraMax) return null;
    var extraPrice = parseCell(extraRow.querySelector('td'));
    if (extraPrice === null) return null;
    var extraCount = people - included;
    return {
      total: base + extraCount * extraPrice,
      perPerson: null,
      base: base,
      included: included,
      extraCount: extraCount,
      extraPrice: extraPrice
    };
  }

  /**
   * Per-vehicle arithmetic: as many vehicles as the group needs (ceil(people / seats)), each at the
   * price of the column whose range covers that many vehicles. Kept apart from the DOM so it can be tested.
   * @param {number} people - Group size.
   * @param {number} seats - People one vehicle carries.
   * @param {Array<{min: number, max: number|null}>} columns - Vehicle range of each price column (max null or
   *   NaN = no upper limit).
   * @param {Array<number|null>} prices - Price per vehicle of each column, in the same order.
   * @returns {{total: number, perPerson: null, perVehicle: number, vehicles: number, seats: number}|null}
   *   The breakdown, or null when there are no seats, no column covers the count or that price is missing.
   */
  function vehicleTotal(people, seats, columns, prices) {
    if (!(seats > 0)) return null;
    var vehicles = Math.ceil(people / seats);
    for (var i = 0; i < columns.length; i += 1) {
      var max = columns[i].max;
      var noLimit = max === null || max === undefined || isNaN(max);
      if (vehicles >= columns[i].min && (noLimit || vehicles <= max)) {
        var perVehicle = prices[i];
        if (typeof perVehicle !== 'number') return null;
        return { total: perVehicle * vehicles, perPerson: null, perVehicle: perVehicle, vehicles: vehicles, seats: seats };
      }
    }
    return null;
  }

  /**
   * Total for a group on a vehicle table (reads the chosen row and the header's vehicle ranges, then
   * applies vehicleTotal).
   * @param {HTMLTableElement} element - Price table with data-pricing="vehicle".
   * @param {number} people - Group size.
   * @param {string} option - Vehicle id (the row's data-option), e.g. "buggy".
   * @returns {{total: number, perPerson: null, perVehicle: number, vehicles: number, seats: number}|null}
   *   The breakdown, or null when the vehicle is unknown or vehicleTotal has no price for it.
   */
  function vehicleQuote(element, people, option) {
    var row = null;
    Array.prototype.forEach.call(element.querySelectorAll(VEHICLE_ROWS), function (candidate) {
      if (candidate.getAttribute('data-option') === option) row = candidate;
    });
    if (!row) return null;
    // Price columns are the header cells with a vehicle range; their order matches the row's cells.
    var columns = Array.prototype.map.call(element.querySelectorAll('thead th[data-min]'), function (cell) {
      return { min: rowNumber(cell, 'data-min'), max: rowNumber(cell, 'data-max') };
    });
    var prices = Array.prototype.map.call(row.querySelectorAll('td'), parseCell);
    return vehicleTotal(people, rowNumber(row, 'data-seats'), columns, prices);
  }

  /**
   * Optional add-on of a vehicle table, charged per vehicle (the Can-Am waterfall): its data-charge="extra" row.
   * @param {string} tourId - Table id, e.g. "canam-e".
   * @returns {{id: string, price: number}|null} The add-on's data-option and its price per vehicle, or null when
   *   the table is not a vehicle table or has no priced extra row.
   */
  function vehicleExtra(tourId) {
    var element = table(tourId);
    if (!element || !isVehicleTable(element)) return null;
    var row = element.querySelector('tbody tr[data-charge="extra"]');
    var price = row ? parseCell(row.querySelector('td')) : null;
    return price === null ? null : { id: row.getAttribute('data-option'), price: price };
  }

  /**
   * Adds an optional per-vehicle extra (the Can-Am waterfall) to a vehicle quote. Kept apart from the DOM so it can
   * be tested.
   * @param {{total: number, perVehicle: number, vehicles: number, seats: number}|null} base - quote() result.
   * @param {number} perVehicle - Price of the extra per vehicle (vehicleExtra()).
   * @returns {{total: number, perPerson: null, perVehicle: number, vehicles: number, seats: number,
   *   addonPerVehicle: number}|null} A new quote with the extra in its total, or null without a quote.
   */
  function withVehicleExtra(base, perVehicle) {
    if (!base) return null;
    return {
      total: base.total + perVehicle * base.vehicles,
      perPerson: null,
      perVehicle: base.perVehicle,
      vehicles: base.vehicles,
      seats: base.seats,
      addonPerVehicle: perVehicle
    };
  }

  /**
   * Combo arithmetic: both tours at their own prices, plus the extra per person for the whole group. Kept apart from the DOM so it can be tested.
   * @param {{total: number, perPerson: number|null, perVehicle?: number, vehicles?: number, seats?: number}|null} base -
   *   quote() result for the combo's first tour (vehicles or a per-person tour).
   * @param {{perPerson: number|null}|null} second - quote() result for its second tour (always per person).
   * @param {number|null} extraPerPerson - The combo's extra per person for this group size.
   * @param {number} people - Group size.
   * @returns {{total: number, basePerPerson: number|null, secondPerPerson: number, extraPerPerson: number,
   *   perPerson: number|null, perVehicle: number|null, vehicles: number|null, seats: number|null}|null} The breakdown
   *   (basePerPerson and perPerson, the sum of the three, only when the first tour is per person), or null when the
   *   price of a tour or the extra is missing.
   */
  function comboTotal(base, second, extraPerPerson, people) {
    if (!base || !second || typeof second.perPerson !== 'number' || typeof extraPerPerson !== 'number') return null;
    var isPerPerson = typeof base.perPerson === 'number';
    return {
      total: base.total + (second.perPerson + extraPerPerson) * people,
      basePerPerson: isPerPerson ? base.perPerson : null,
      secondPerPerson: second.perPerson,
      extraPerPerson: extraPerPerson,
      perPerson: isPerPerson ? base.perPerson + second.perPerson + extraPerPerson : null,
      perVehicle: typeof base.perVehicle === 'number' ? base.perVehicle : null,
      vehicles: base.vehicles || null,
      seats: base.seats || null
    };
  }

  /**
   * Price of a tour for a group, whatever its pricing model.
   * @param {string} tourId - Tour id.
   * @param {number} people - Group size.
   * @param {string} option - Column name (per-person tables) or vehicle id (vehicle tables).
   * @returns {{total: number, perPerson: number|null, base?: number, included?: number, extraCount?: number,
   *   extraPrice?: number, perVehicle?: number, vehicles?: number, seats?: number}|null}
   *   perPerson is set for per-person tours; base/included/extra* for charters; perVehicle/vehicles/seats
   *   for vehicle tables. null when the tour is priced on request or nothing covers that group.
   */
  function quote(tourId, people, option) {
    var element = table(tourId);
    if (!element) return null;
    if (element.getAttribute('data-pricing') === 'charter') return charterQuote(element, people);
    if (isVehicleTable(element)) return vehicleQuote(element, people, option);
    var perPerson = perPersonPrice(element, people, option);
    return perPerson === null ? null : { total: perPerson * people, perPerson: perPerson };
  }

  /**
   * Finds the table of a tour's optional round-trip transport.
   * @param {string} tourId - Tour id (data-tour), e.g. "catamaran" or "canam".
   * @returns {HTMLTableElement|null} The table, or null when the tour sells no transport apart.
   */
  function transferTable(tourId) {
    return document.querySelector('table[data-pricing="transfer"][data-tour="' + tourId + '"]');
  }

  /**
   * Whether a tour's transport is an optional add-on with its own price (it has a transport table).
   * @param {string} tourId - Tour id.
   * @returns {boolean} True when it can be added to the booking.
   */
  function hasTransfer(tourId) {
    return transferTable(tourId) !== null;
  }

  /**
   * Price of a tour's optional round-trip transport (table data-pricing="transfer") for a group.
   * @param {string} tourId - Tour id, e.g. "catamaran" or "canam".
   * @param {number} people - Group size.
   * @returns {number|null} USD for the whole group, or null when no row covers that size (or no table).
   */
  function transfer(tourId, people) {
    var element = transferTable(tourId);
    if (!element) return null;
    if (element.querySelector('tbody tr[data-charge="flat"]')) {
      var flat = charterQuote(element, people);
      return flat && flat.total;
    }
    var price = null;
    element.querySelectorAll('tbody tr').forEach(function (row) {
      if (people >= rowNumber(row, 'data-min') && people <= rowNumber(row, 'data-max')) {
        price = parseCell(row.querySelector('td'));
      }
    });
    return price;
  }

  /**
   * Largest group a tour's transport table has a price for (boats: above it, the transport is quoted).
   * @param {string} tourId - Tour id.
   * @returns {number|null} People, or null when there is no transport table.
   */
  function transferMax(tourId) {
    var element = transferTable(tourId);
    return element ? maxPeople(element.getAttribute('data-prices')) : null;
  }

  /**
   * Largest group a tour's table covers.
   * @param {string} tourId - Tour id.
   * @returns {number|null} People, or null when the tour has no table.
   */
  function maxPeople(tourId) {
    var element = table(tourId);
    if (!element) return null;
    var largest = null;
    element.querySelectorAll('tbody tr[data-max]').forEach(function (row) {
      var max = rowNumber(row, 'data-max');
      if (!isNaN(max) && (largest === null || max > largest)) largest = max;
    });
    return largest;
  }

  /**
   * Lowest price of one table, of a tour that groups several tables (the boats share
   * data-tour="catamaran"), or the lowest price per person of every per-person tour (vehicle
   * prices are per vehicle and combo prices are add-ons, so "all" leaves them out). Parts joined by "+"
   * add up (a horseback combo: "horse+city+combo").
   * Extra rows are skipped: they are add-ons, not a price you can book on its own.
   * @param {string} tourId - Table id (data-prices), group id (data-tour), "all", or parts joined by "+".
   * @returns {number|null} USD, or null when nothing is priced (or a part has no price).
   */
  function minPrice(tourId) {
    if (tourId.indexOf('+') > -1) {
      var parts = tourId.split('+').map(minPrice);
      return parts.indexOf(null) > -1 ? null : parts.reduce(function (sum, amount) { return sum + amount; }, 0);
    }
    // "all" = per-person tables (neither charter, transfer, vehicle nor combo, the same rule as
    // tools/lib/prices.mjs); transfer tables are add-ons, never a "from" price.
    var scopes = tourId === 'all'
      ? ['table[data-prices]:not([data-pricing="charter"]):not([data-pricing="transfer"]):not([data-pricing="vehicle"]):not([data-pricing="combo"])']
      : ['table[data-prices="' + tourId + '"]', 'table[data-tour="' + tourId + '"]'].map(function (scope) {
        return scope + ':not([data-pricing="transfer"])';
      });
    var cells = scopes.map(function (scope) {
      return scope + ' tbody tr:not([data-charge="extra"]) td';
    }).join(', ');
    var lowest = null;
    document.querySelectorAll(cells).forEach(function (cell) {
      var amount = parseCell(cell);
      if (amount !== null && (lowest === null || amount < lowest)) lowest = amount;
    });
    return lowest;
  }

  /**
   * Share of the total that books a per-person tour, from its table's data-deposit-percent.
   * @param {string} tourId - Table id (data-prices), e.g. "damajagua".
   * @returns {number|null} Percent (e.g. 50), or null when the tour has no table or no percent.
   */
  function depositPercent(tourId) {
    var element = table(tourId);
    if (!element) return null;
    var percent = parseFloat(element.getAttribute('data-deposit-percent'));
    return isFinite(percent) && percent > 0 ? percent : null;
  }

  /**
   * Deposit that books a tour: a boat's fixed data-deposit, or data-deposit-percent of the
   * group's total for a per-person tour.
   * @param {string} tourId - Table id (data-prices), e.g. "boat-viking" or "damajagua".
   * @param {number|null} [total] - Group total in USD (needed for a percent deposit).
   * @returns {number|null} USD (cents kept), or null when there is no deposit or no total to take it from.
   */
  function deposit(tourId, total) {
    var element = table(tourId);
    if (!element) return null;
    var amount = parseFloat(element.getAttribute('data-deposit'));
    if (isFinite(amount) && amount > 0) return amount;
    var percent = depositPercent(tourId);
    if (percent === null || typeof total !== 'number' || !isFinite(total)) return null;
    return Math.round(total * percent) / 100;
  }

  /**
   * Formats a USD amount the same way the tables do ("US$1,250"); an amount with cents (half of
   * an odd total) keeps two decimals ("US$17.50").
   * @param {number} amount - Amount in USD.
   * @returns {string} Formatted amount.
   */
  function format(amount) {
    var decimals = amount % 1 === 0 ? 0 : 2;
    return 'US$' + amount.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  }

  document.querySelectorAll('[data-price-from]').forEach(function (element) {
    var amount = minPrice(element.getAttribute('data-price-from'));
    if (amount !== null) element.textContent = format(amount);
  });

  window.SitePrices = {
    options: options, quote: quote, maxPeople: maxPeople, minPrice: minPrice,
    deposit: deposit, depositPercent: depositPercent, format: format,
    hasTransfer: hasTransfer, transfer: transfer, transferMax: transferMax, vehicleTotal: vehicleTotal, parseCell: parseCell,
    vehicleExtra: vehicleExtra, withVehicleExtra: withVehicleExtra, comboTotal: comboTotal
  };
})();
