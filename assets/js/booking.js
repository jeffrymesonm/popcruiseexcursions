/**
 * booking.js — Booking form that ends in a WhatsApp chat or an email.
 *
 * - The visitor picks a tour, zipline (only for tours whose table has a zipline column), the boat
 *   (only for the "catamaran or yacht" tour: each boat has its own table, data-prices="boat-<id>"),
 *   the vehicle (only for "Buggies & ATVs" and the combo built on it: a row of its data-pricing="vehicle" table), group size,
 *   date, name and optionally the ship. A live estimate shows the total and how it is made up
 *   (price per person × people, boat price + extra people for a boat, or vehicles × price per
 *   vehicle for buggies, with as many vehicles as the group needs),
 *   read from the price tables through SitePrices (prices.js). It also shows the deposit that
 *   books the tour (a boat's fixed amount, or a share of the total for the other tours), which
 *   the message repeats. For a boat or a Can-Am tour, the visitor can add the round-trip transport from the port
 *   (switch off by default; price from that tour's transfer table, more than its largest group = "we quote it").
 * - Can-Am tours (tour "canam", src/partials/canam.html): the visitor picks the route (each option names its price
 *   table in data-table) and, when that table has a per-vehicle extra, may add it (Route E: the waterfall).
 * - Combos (tour "combo", src/partials/combos.html): the visitor picks the combo and, when it is built on the
 *   buggies, the vehicle (the same field as "Buggies & ATVs"). A combo costs its two tours (vehicles × price per
 *   vehicle or the horseback price per person, and the City Tour or Beach Day price per person) plus the extra per
 *   person of the data-pricing="combo" table (SitePrices.comboTotal).
 *   They are booked and paid like any other tour.
 * - Like the boats, Can-Am tours depend on availability: the form shows a notice, offers no online payment, and the
 *   message carries the 50% deposit (of the total with the transport, when added).
 * - Pay with PayPal: for the tours booked with a share of the total (not boats or Can-Am tours), the [data-paypal] block under
 *   the estimate lets the visitor pick the deposit or the full price (both amounts shown). Hidden unless the block
 *   has a PayPal Client ID and a Formspree endpoint, and until paypal-checkout.js runs (enablePayPal), so it
 *   never shows without buttons. The payment itself is paypal-checkout.js, through
 *   window.SiteBooking (below): it validates the form, reads the amount and the booking, shows statuses and,
 *   once paid, hides the block for good and adds the payment lines to any later WhatsApp or email message.
 *   The payment status is kept in this tab's sessionStorage ("pce-paid"), so a reload shows it again instead of
 *   offering a second payment (closing the tab forgets it).
 * - Two buttons send the same booking: "Book on WhatsApp" (the submit button, also Enter) opens
 *   WhatsApp with the booking already written, ready to send. "Book by email" ([data-booking-email]) first asks
 *   for the visitor's email ([data-email-step]), then emails the booking to the team through Formspree
 *   (formspree.js) with that address as reply-to, and says on the page whether it went out. The same booking is
 *   never sent twice. Only when Formspree cannot be used (no address set, its script did not load) does it open
 *   the visitor's email app instead. Either way the fields are validated first and the booking is written in the
 *   message language. Nothing is sent before the visitor asks for it, and nothing they type is logged.
 * - "Book this tour" buttons ([data-book]) preselect their tour before jumping to the form;
 *   "Book this boat" buttons also carry data-book-boat and preselect the boat, and "Book this combo" buttons
 *   data-book-combo, "Book this route" buttons data-book-route. Links from other pages (the port pages) do the same with ?tour=<id>&boat=<id>&combo=<id>&route=<id> in the URL. Without ?tour=, a page
 *   can name its own tour with data-default-tour (the catamaran page: data-default-tour="catamaran").
 * - The photo next to the form follows the selection: the chosen boat or vehicle, else the tour
 *   ([data-booking-photo] = "tour:boat", "tour:vehicle" or "tour"; "default" when none matches). A combo shows
 *   its base ("buggy:atv", "horse").
 * Dates: the earliest allowed date is "today" in Puerto Plata (America/Santo_Domingo), because
 * the tour happens there, whatever the visitor's own time zone is.
 */
(function () {
  'use strict';

  var form = document.querySelector('[data-booking-form]');
  if (!form) return;

  /**
   * Fallback for a page where prices.js, whatsapp.js, i18n.js or the translations did not load (e.g. a
   * failed download on a ship's Wi-Fi): the form can neither price nor write the booking, and the browser
   * must still never submit it (that would reload the page with the name and ship in the URL). The
   * WhatsApp button opens the plain chat (number of the page's wa.me links, no text) and the email button
   * an empty email to the business.
   * @param {HTMLFormElement} bookingForm - The booking form.
   * @returns {void}
   */
  function useDirectChannels(bookingForm) {
    bookingForm.addEventListener('submit', function (event) {
      event.preventDefault();
      var chatLink = document.querySelector('a[href^="https://wa.me/"]');
      if (chatLink) window.open(chatLink.href.split('?')[0], '_blank', 'noopener');
    });
    var mailButton = bookingForm.querySelector('[data-booking-email]');
    if (mailButton) {
      mailButton.addEventListener('click', function () {
        window.location.href = 'mailto:' + mailButton.getAttribute('data-booking-email');
      });
    }
  }

  /**
   * Whether the booking message can be written: i18n.js and its dictionaries loaded. Without them every
   * line of the booking would be a raw key such as "booking.msg.total".
   * @returns {boolean} True when the message language translates the booking keys.
   */
  function canWriteMessage() {
    var i18n = window.SiteI18n;
    return !!i18n && i18n.t('booking.msg.total', i18n.messageLanguage()) !== 'booking.msg.total';
  }

  if (!window.SitePrices || !window.SiteWhatsApp || !canWriteMessage()) {
    useDirectChannels(form);
    return;
  }

  var MIN_PEOPLE = 1;
  var MAX_PEOPLE = 50;
  var TOUR_TIME_ZONE = 'America/Santo_Domingo';
  /** Tour whose price depends on the boat chosen in the "boat" field. */
  var BOAT_TOUR = 'catamaran';
  /** Tour priced per vehicle: its options are the vehicles of the "vehicle" field. */
  var VEHICLE_TOUR = 'buggy';
  /** Tour made of two activities, priced on the combo of the "combo" field (src/partials/combos.html). */
  var COMBO_TOUR = 'combo';
  /** Tour priced per Can-Am on the route of the "route" field (src/partials/canam.html). */
  var CANAM_TOUR = 'canam';
  /** Price table of the combos' extra per person (data-pricing="combo"); it also holds their deposit percent. */
  var COMBO_TABLE = 'combo';

  var tourSelect = form.elements.tour;
  var boatSelect = form.elements.boat;
  var boatField = form.querySelector('[data-boat-field]');
  var vehicleSelect = form.elements.vehicle;
  var vehicleField = form.querySelector('[data-vehicle-field]');
  var ziplineInput = form.elements.zipline;
  var ziplineField = form.querySelector('[data-zipline-field]');
  var transferInput = form.elements.transfer;
  var transferField = form.querySelector('[data-transfer-field]');
  var comboSelect = form.elements.combo;
  var comboField = form.querySelector('[data-combo-field]');
  var routeSelect = form.elements.route;
  var routeField = form.querySelector('[data-route-field]');
  var waterfallInput = form.elements.waterfall;
  var waterfallField = form.querySelector('[data-waterfall-field]');
  var peopleInput = form.elements.people;
  var dateInput = form.elements.date;
  var estimateValue = form.querySelector('[data-estimate-value]');
  var estimateDetail = form.querySelector('[data-estimate-detail]');
  var estimateDeposit = form.querySelector('[data-estimate-deposit]');
  var boatNotice = form.querySelector('[data-boat-notice]');
  var canamNotice = form.querySelector('[data-canam-notice]');
  var statusElement = form.querySelector('[data-form-status]');
  var emailButton = form.querySelector('[data-booking-email]');
  var emailLabel = form.querySelector('[data-email-label]');
  var emailStep = form.querySelector('[data-email-step]');
  var emailInput = form.elements.email;
  var payBlock = form.querySelector('[data-paypal]');
  var payAmounts = {
    deposit: form.querySelector('[data-paypal-amount="deposit"]'),
    total: form.querySelector('[data-paypal-amount="total"]')
  };
  /** Formspree address "Book by email" sends to, or null when it cannot be used (then the email app opens). */
  var emailEndpoint = window.SiteFormspree && emailStep && emailInput ? window.SiteFormspree.endpoint(payBlock) : null;
  /** True while a booking is on its way to Formspree: the button waits. */
  var sendingEmail = false;
  /** True after the first try to send by email: from then on the address is re-checked as the visitor types. */
  var hasTriedEmail = false;
  /** The last booking Formspree accepted (its fields as JSON): the same one is not sent again. */
  var lastEmailSent = null;
  var payConfig = readPayConfig();
  /** sessionStorage key of the payment made in this tab (markPaid), shown again after a reload. */
  var PAID_KEY = 'pce-paid';
  /** What markPaid() received once the booking is paid (the block then stays hidden), else null. */
  var paidResult = null;
  /** True once paypal-checkout.js runs (enablePayPal): the pay block never shows before, so never without buttons. */
  var payPalEnabled = false;
  var photos = Array.prototype.slice.call(document.querySelectorAll('[data-booking-photo]'));
  var hasTriedSubmit = false;

  /** Key of the status message on screen, or null (cleared as soon as the visitor edits the form). */
  var statusKey = null;

  /**
   * Translates a key with SiteI18n, or returns the key when i18n is unavailable.
   * @param {string} key - Translation key.
   * @returns {string} Text in the current language.
   */
  function t(key) {
    return window.SiteI18n ? window.SiteI18n.t(key) : key;
  }

  /**
   * Fills the {placeholders} of an already translated text.
   * @param {string} text - Translated template, e.g. t("booking.estimate.large") ("… {max} …").
   * @param {Object<string, string|number>} values - Placeholder values by name.
   * @returns {string} Text with every known placeholder replaced (unknown ones are left as is).
   */
  function fill(text, values) {
    return text.replace(/\{(\w+)\}/g, function (match, name) {
      return Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : match;
    });
  }

  /**
   * Current page language.
   * @returns {string} "es", "en", "fr" or "it".
   */
  function language() {
    return window.SiteI18n ? window.SiteI18n.getLanguage() : document.documentElement.lang || 'es';
  }

  /**
   * Language of the WhatsApp message: the team reads Spanish and English, so French and
   * Italian pages write their booking in English (SiteI18n.messageLanguage).
   * @returns {string} "es" or "en".
   */
  function messageLanguage() {
    return window.SiteI18n ? window.SiteI18n.messageLanguage() : language();
  }

  /**
   * Translates a key into the message language.
   * @param {string} key - Translation key.
   * @returns {string} Text for the WhatsApp message.
   */
  function tm(key) {
    return window.SiteI18n ? window.SiteI18n.t(key, messageLanguage()) : key;
  }

  /**
   * Visible text of a translatable element (a select option), in the message language.
   * When the page is already in that language the element's own text is used, since Spanish
   * static copy lives only in the markup.
   * @param {HTMLElement} element - Element with optional data-i18n.
   * @returns {string} Text for the WhatsApp message.
   */
  function messageText(element) {
    var key = element.getAttribute('data-i18n');
    if (!key || messageLanguage() === language()) return element.textContent.trim();
    return tm(key);
  }

  /**
   * Today's date in Puerto Plata as YYYY-MM-DD (the format of <input type="date">).
   * Falls back to the UTC date if the browser lacks time-zone support.
   * @returns {string} ISO calendar date.
   */
  function todayInPuertoPlata() {
    try {
      // en-CA formats dates as YYYY-MM-DD.
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: TOUR_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit'
      }).format(new Date());
    } catch (error) {
      return new Date().toISOString().slice(0, 10);
    }
  }

  /**
   * Formats a YYYY-MM-DD date for the WhatsApp message, with the month spelled out so
   * day and month can never be swapped by the reader.
   * @param {string} value - ISO calendar date.
   * @returns {string} e.g. "3 de diciembre de 2026" / "December 3, 2026".
   */
  function formatDate(value) {
    var date = new Date(value + 'T00:00:00Z');
    if (isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat(messageLanguage() === 'en' ? 'en-US' : 'es-DO', {
      day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
    }).format(date);
  }

  /**
   * Reads the group size as an integer.
   * @returns {number} People, or NaN when the field is not a whole number.
   */
  function people() {
    var raw = peopleInput.value.trim();
    return /^\d+$/.test(raw) ? parseInt(raw, 10) : NaN;
  }

  /**
   * Price table that applies to the current selection: the chosen boat's table for the boat
   * tour, the chosen route's for the Can-Am, the combo table for a combo (its deposit percent; the price itself
   * is comboQuote()'s), otherwise the tour's own table.
   * @returns {string} Table id (data-prices), e.g. "horse", "boat-libreterre", "canam-b" or "combo".
   */
  function priceTableId() {
    if (tourSelect.value === COMBO_TOUR) return COMBO_TABLE;
    if (tourSelect.value === CANAM_TOUR) return routeSelect.options[routeSelect.selectedIndex].getAttribute('data-table');
    return tourSelect.value === BOAT_TOUR ? 'boat-' + boatSelect.value : tourSelect.value;
  }

  /**
   * Price option for the selected tour: the chosen vehicle for buggies, the route for the Can-Am; otherwise "zipline" when
   * available and switched on, else "basic".
   * @returns {string} Option name (column) or vehicle id (row of a vehicle table).
   */
  function currentOption() {
    if (tourSelect.value === VEHICLE_TOUR) return vehicleSelect.value;
    if (tourSelect.value === CANAM_TOUR) return routeSelect.value;
    var tourOptions = window.SitePrices.options(priceTableId());
    if (tourOptions.indexOf('zipline') > -1 && ziplineInput.checked) return 'zipline';
    return tourOptions.indexOf('basic') > -1 ? 'basic' : (tourOptions[0] || 'basic');
  }

  /**
   * First tour of the chosen combo (its data-combo-base): "buggy", a vehicle of the Vehicle field (the same one
   * the buggy tour uses), or a per-person tour (the table data-combo-base names).
   * @returns {{tableId: string, option: string}} Price table id and option (vehicle id or "basic").
   */
  function comboBase() {
    var base = comboSelect.options[comboSelect.selectedIndex].getAttribute('data-combo-base');
    return { tableId: base, option: base === VEHICLE_TOUR ? vehicleSelect.value : 'basic' };
  }

  /**
   * Second tour of the chosen combo, always priced per person (its data-combo-second).
   * @returns {string} Tour id and price table id, "city" or "beach".
   */
  function comboSecond() {
    return comboSelect.options[comboSelect.selectedIndex].getAttribute('data-combo-second');
  }

  /**
   * Option of the tour field for a tour, to name it inside a combo.
   * @param {string} tourId - Tour id, e.g. "city".
   * @returns {HTMLOptionElement} Its option (its text is the tour's name in the page language).
   */
  function tourOption(tourId) {
    return Array.prototype.filter.call(tourSelect.options, function (option) {
      return option.value === tourId;
    })[0];
  }

  /**
   * Whether the route's per-vehicle extra (the Route E waterfall) is booked: a Can-Am route whose table has one, with
   * the switch on. The only source for the price, its detail and the message, so a switch left on for another route or
   * tour never adds anything.
   * @returns {boolean} True when the extra is added.
   */
  function waterfallActive() {
    return tourSelect.value === CANAM_TOUR && window.SitePrices.vehicleExtra(priceTableId()) !== null && waterfallInput.checked;
  }

  /**
   * Price of a combo for a group: both tours plus the extra per person.
   * @param {number} count - Group size (1 to MAX_PEOPLE).
   * @returns {{state: string, price?: Object, count?: number, max?: number|null}} Same shape as currentQuote():
   *   "priced" (price = SitePrices.comboTotal() result) or "large" (no row covers that group).
   */
  function comboQuote(count) {
    var prices = window.SitePrices;
    var base = comboBase();
    var extra = prices.quote(COMBO_TABLE, count, 'basic');
    var price = prices.comboTotal(prices.quote(base.tableId, count, base.option),
      prices.quote(comboSecond(), count, 'basic'), extra && extra.perPerson, count);
    if (!price) return { state: 'large', max: prices.maxPeople(COMBO_TABLE) };
    return { state: 'priced', price: price, count: count };
  }

  /**
   * Validation rules: each returns an error key, or '' when the value is valid.
   */
  var rules = {
    people: function () {
      var count = people();
      return count >= MIN_PEOPLE && count <= MAX_PEOPLE ? '' : 'booking.error.people';
    },
    date: function () {
      var value = dateInput.value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'booking.error.date';
      return value < todayInPuertoPlata() ? 'booking.error.datePast' : '';
    },
    name: function () {
      return form.elements.name.value.trim().length >= 2 ? '' : 'booking.error.name';
    }
  };

  /**
   * Shows or clears the error for one field.
   * @param {string} name - Field name.
   * @param {string} errorKey - Translation key of the error, or '' to clear.
   * @returns {void}
   */
  function renderFieldError(name, errorKey) {
    var input = form.elements[name];
    var message = form.querySelector('[data-error-for="' + name + '"]');
    if (!input || !message) return;
    if (errorKey) {
      input.setAttribute('aria-invalid', 'true');
      message.textContent = t(errorKey);
      message.hidden = false;
    } else {
      input.removeAttribute('aria-invalid');
      message.textContent = '';
      message.hidden = true;
    }
  }

  /**
   * Validates every field and renders the results.
   * @returns {HTMLElement|null} First invalid input, or null when the form is valid.
   */
  function validateAll() {
    var firstInvalid = null;
    Object.keys(rules).forEach(function (name) {
      var errorKey = rules[name]();
      renderFieldError(name, errorKey);
      if (errorKey && !firstInvalid) firstInvalid = form.elements[name];
    });
    return firstInvalid;
  }

  /**
   * Shows a status line under the buttons. Once the booking is paid, "no status" means the payment
   * status, so editing the form never hides the booking code from the visitor. The line is never hidden,
   * only emptied (styles.css collapses it), so screen readers already know the live region and announce
   * each new text.
   * @param {string|null} key - Translation key, or null to clear (or to go back to the payment status).
   * @param {'success'|'error'|'info'} [tone] - Visual tone (info: neutral).
   * @param {Object<string, string|number>} [values] - Values of the text's {placeholders}.
   * @returns {void}
   */
  function renderStatus(key, tone, values) {
    if (!key && paidResult) {
      renderStatus(paidResult.key, paidResult.tone, paidResult.values);
      return;
    }
    statusKey = key;
    statusElement.classList.remove('form__status--success', 'form__status--error', 'form__status--info');
    if (!key) {
      statusElement.textContent = '';
      return;
    }
    statusElement.classList.add('form__status--' + (tone || 'success'));
    statusElement.textContent = fill(t(key), values || {});
  }

  /**
   * Works out the price for the current selection.
   * @returns {{state: string, price?: Object, count?: number, max?: number|null}}
   *   state: "priced" (price = SitePrices.quote() result), "quote" (tour priced on request),
   *   "large" (group above the table; max = largest group it covers)
   *   or "invalid" (group size not a valid number).
   */
  function currentQuote() {
    var count = people();
    if (!(count >= MIN_PEOPLE)) return { state: 'invalid' };
    // Above the form's limit no price is shown (vehicle and boat tables have no upper row, so they
    // would price any group, while sending says "1 to 50"): the group is quoted on request instead.
    if (count > MAX_PEOPLE) return { state: 'large', max: MAX_PEOPLE };
    if (tourSelect.value === COMBO_TOUR) return comboQuote(count);
    var tableId = priceTableId();
    if (!window.SitePrices.options(tableId).length) return { state: 'quote' };
    var price = window.SitePrices.quote(tableId, count, currentOption());
    if (!price) return { state: 'large', max: window.SitePrices.maxPeople(tableId) };
    if (waterfallActive()) price = window.SitePrices.withVehicleExtra(price, window.SitePrices.vehicleExtra(tableId).price);
    return { state: 'priced', price: price, count: count };
  }

  /**
   * Text for "N people" in the current language.
   * @param {number} count - Group size.
   * @returns {string} e.g. "4 personas" / "1 person".
   */
  function peopleLabel(count) {
    return count + ' ' + t(count === 1 ? 'booking.person' : 'booking.persons');
  }

  /**
   * Explains how a total is made up, under the estimate.
   * @param {Object} price - SitePrices.quote() result.
   * @param {number} count - Group size.
   * @returns {string} e.g. "US$65 por persona × 8 personas", "3 × Buggy · US$100 por vehículo
   *   (5 personas)", "Barco privado completo, hasta 15 personas", "US$1,000 por el barco + 2 ×
   *   US$25 por persona adicional" ; with the waterfall, "2 × Can-Am · Ruta E · Jamao (4 h) ·
   *   US$425 por vehículo (6 personas) + 2 × US$50 cascada"; for a combo, "2 × Buggy · US$120 por vehículo +
   *   3 × US$20 City Tour Puerto Plata + 3 × US$15 de extra" or "2 × (US$85 Cabalgata + US$30 City Tour Puerto Plata +
   *   US$20 de extra)".
   */
  function priceDetail(price, count) {
    var format = window.SitePrices.format;
    if (price.extraPerPerson !== undefined) {
      return fill(t(price.vehicles ? 'booking.estimate.comboVehicle' : 'booking.estimate.comboPerson'), {
        count: price.vehicles,
        vehicle: vehicleSelect.options[vehicleSelect.selectedIndex].textContent.trim(),
        price: format(price.perVehicle || 0),
        base: format(price.basePerPerson || 0),
        baseTour: tourOption(comboBase().tableId).textContent.trim(),
        second: format(price.secondPerPerson),
        tour: tourOption(comboSecond()).textContent.trim(),
        persons: count,
        extra: format(price.extraPerPerson)
      });
    }
    if (price.perPerson !== null) {
      return format(price.perPerson) + ' ' + t('price.perPerson') + ' × ' + peopleLabel(count);
    }
    if (price.vehicles) {
      var select = tourSelect.value === CANAM_TOUR ? routeSelect : vehicleSelect;
      var detail = fill(t('booking.estimate.vehicle'), {
        count: price.vehicles,
        vehicle: select.options[select.selectedIndex].textContent.trim(),
        price: format(price.perVehicle),
        people: peopleLabel(count)
      });
      return price.addonPerVehicle
        ? detail + ' ' + fill(t('booking.estimate.vehicleAddon'), { count: price.vehicles, price: format(price.addonPerVehicle) })
        : detail;
    }
    if (price.extraCount > 0) {
      return fill(t('booking.estimate.charterExtra'), {
        base: format(price.base), count: price.extraCount, extra: format(price.extraPrice)
      });
    }
    return fill(t('booking.estimate.charter'), { max: price.included });
  }

  /**
   * Round-trip transport the visitor added to a boat or Can-Am booking.
   * @param {number} count - Group size.
   * @returns {{state: string, amount?: number, max?: number|null}} state: "none" (another tour, or the
   *   switch is off), "priced" (amount in USD for the group) or "quote" (group above the transfer
   *   table; max = the largest group it covers).
   */
  function currentTransfer(count) {
    if (transferField.hidden || !transferInput.checked) return { state: 'none' };
    var amount = window.SitePrices.transfer(tourSelect.value, count);
    if (amount === null) return { state: 'quote', max: window.SitePrices.transferMax(tourSelect.value) };
    return { state: 'priced', amount: amount };
  }

  /**
   * Total of the tour plus the transport when it was added and has a price.
   * @param {Object} result - currentQuote() result with state "priced".
   * @returns {number} USD.
   */
  function totalWithTransfer(result) {
    var transfer = currentTransfer(result.count);
    return result.price.total + (transfer.state === 'priced' ? transfer.amount : 0);
  }

  /**
   * Transport part of the estimate detail, for the tours where it is optional (boats, Can-Am).
   * @param {number} count - Group size.
   * @returns {string} '' for other tours, else " · sin transporte", " · + US$160 transporte ida y
   *   vuelta" or " · transporte para más de 45 personas: te lo cotizamos".
   */
  function transferDetail(count) {
    if (transferField.hidden) return '';
    var transfer = currentTransfer(count);
    if (transfer.state === 'priced') {
      return ' · ' + fill(t('booking.estimate.withTransfer'), { amount: window.SitePrices.format(transfer.amount) });
    }
    if (transfer.state === 'quote') return ' · ' + fill(t('booking.estimate.transferLarge'), { max: transfer.max });
    return ' · ' + t('booking.estimate.noTransfer');
  }

  /**
   * Shows the photo of what is being booked and hides the others: the chosen boat ("catamaran:<boat>")
   * or vehicle ("buggy:<vehicle>") when the tour has one, else the tour itself, else "default".
   * @returns {void}
   */
  function renderPhoto() {
    var tour = tourSelect.value;
    var wanted = [tour, 'default'];
    if (tour === BOAT_TOUR) wanted.unshift(tour + ':' + boatSelect.value);
    if (tour === VEHICLE_TOUR) wanted.unshift(tour + ':' + vehicleSelect.value);
    if (tour === COMBO_TOUR) {
      var base = comboBase();
      wanted = [base.tableId + ':' + base.option, base.tableId, 'default'];
    }
    var shown = null;
    for (var i = 0; i < wanted.length && !shown; i++) {
      for (var j = 0; j < photos.length && !shown; j++) {
        if (photos[j].getAttribute('data-booking-photo') === wanted[i]) shown = photos[j];
      }
    }
    photos.forEach(function (photo) {
      photo.hidden = photo !== shown;
    });
  }

  /**
   * Refreshes the boat, vehicle, route and combo fields, the zipline, transport and waterfall switches, the
   * availability notices (boats, Can-Am tours), the photo and the live estimate.
   * @returns {void}
   */
  function renderEstimate() {
    renderPhoto();
    boatField.hidden = tourSelect.value !== BOAT_TOUR;
    boatNotice.hidden = tourSelect.value !== BOAT_TOUR;
    var isCombo = tourSelect.value === COMBO_TOUR;
    var isCanAm = tourSelect.value === CANAM_TOUR;
    vehicleField.hidden = (isCombo ? comboBase().tableId : tourSelect.value) !== VEHICLE_TOUR;
    comboField.hidden = !isCombo;
    routeField.hidden = !isCanAm;
    canamNotice.hidden = !isCanAm;
    waterfallField.hidden = !isCanAm || window.SitePrices.vehicleExtra(priceTableId()) === null;
    // Only for the tours with a transport price table (boats, Can-Am): in the others it is included.
    transferField.hidden = !window.SitePrices.hasTransfer(tourSelect.value);
    ziplineField.hidden = window.SitePrices.options(priceTableId()).indexOf('zipline') === -1;

    var result = currentQuote();
    if (result.state === 'priced') {
      estimateValue.textContent = window.SitePrices.format(totalWithTransfer(result));
      estimateDetail.textContent = priceDetail(result.price, result.count) + transferDetail(result.count);
    } else if (result.state === 'quote') {
      estimateValue.textContent = t('booking.estimate.quote');
      estimateDetail.textContent = t('booking.estimate.quoteDetail');
    } else if (result.state === 'large') {
      estimateValue.textContent = t('booking.estimate.quote');
      estimateDetail.textContent = fill(t('booking.estimate.large'), { max: result.max || MAX_PEOPLE });
    } else {
      estimateValue.textContent = '—';
      estimateDetail.textContent = '';
    }

    // Deposit line: a group size the form accepts and a deposit (a boat's fixed one, or a share of a known total).
    var bookable = result.state !== 'invalid' && people() <= MAX_PEOPLE;
    var depositAmount = bookable ? window.SitePrices.deposit(priceTableId(), quotedTotal(result)) : null;
    var percent = window.SitePrices.depositPercent(priceTableId());
    estimateDeposit.hidden = depositAmount === null;
    estimateDeposit.textContent = depositAmount === null
      ? ''
      : fill(t(percent === null ? 'booking.estimate.deposit' : 'booking.estimate.depositPercent'), {
        deposit: window.SitePrices.format(depositAmount), percent: percent
      });
    renderPayPal();
  }

  /**
   * Reads the PayPal Client ID and the Formspree endpoint of the pay block.
   * @returns {{clientId: string, endpoint: string}|null} Both values, or null when the block is missing or
   *   either value is empty or malformed (the block then stays hidden).
   */
  function readPayConfig() {
    if (!payBlock || !payAmounts.deposit || !payAmounts.total || !form.elements.payKind) return null;
    var clientId = (payBlock.getAttribute('data-paypal-client-id') || '').trim();
    var endpoint = window.SiteFormspree ? window.SiteFormspree.endpoint(payBlock) : null;
    if (!/^[A-Za-z0-9_-]{20,}$/.test(clientId) || !endpoint) return null;
    return { clientId: clientId, endpoint: endpoint };
  }

  /**
   * Amounts the visitor can pay online for the current selection. Only a share-of-the-total deposit is
   * paid online: boats (fixed deposit) and Can-Am tours depend on availability and are confirmed first.
   * @returns {{deposit: number, total: number, percent: number}|null} USD amounts and the deposit percent, or
   *   null for boats, Can-Am tours, groups without a price, or once the booking is paid.
   */
  function payableAmounts() {
    if (paidResult || tourSelect.value === CANAM_TOUR) return null;
    var percent = window.SitePrices.depositPercent(priceTableId());
    var total = quotedTotal(currentQuote());
    if (percent === null || total === null) return null;
    var deposit = window.SitePrices.deposit(priceTableId(), total);
    return deposit === null ? null : { deposit: deposit, total: total, percent: percent };
  }

  /**
   * Shows the pay block with the deposit and the full price, or hides it when there is nothing to pay
   * online or the block is not configured.
   * @returns {void}
   */
  function renderPayPal() {
    if (!payConfig || !payPalEnabled) return;
    var amounts = payableAmounts();
    payBlock.hidden = !amounts;
    if (!amounts) return;
    var format = window.SitePrices.format;
    payAmounts.deposit.textContent = fill(t('booking.pay.deposit'), { amount: format(amounts.deposit) });
    payAmounts.total.textContent = fill(t('booking.pay.total'), { amount: format(amounts.total) });
  }

  /**
   * What the visitor is about to pay online: the option checked in the pay block.
   * @returns {{kind: 'deposit'|'total', amount: number, percent: number, total: number}|null} The chosen amount in
   *   USD, the deposit percent and the booking's full price (for the balance due on the tour day), or null when
   *   nothing can be paid online right now.
   */
  function payment() {
    var amounts = payConfig ? payableAmounts() : null;
    if (!amounts) return null;
    var kind = form.elements.payKind.value === 'total' ? 'total' : 'deposit';
    return { kind: kind, amount: amounts[kind], percent: amounts.percent, total: amounts.total };
  }

  /**
   * Group total of a quote (with the transport, when added), which a percent deposit is taken from.
   * @param {Object} result - currentQuote() result.
   * @returns {number|null} USD, or null when the quote has no price.
   */
  function quotedTotal(result) {
    return result.state === 'priced' ? totalWithTransfer(result) : null;
  }

  /**
   * Names what is being booked, in the message language: the tour plus the boat, vehicle, route or combo
   * (and its vehicle) and the zipline or waterfall choice when the form shows those fields.
   * @returns {string} e.g. "Buggies y ATV — Buggy", "Charcos de Damajagua (con zipline)", "Tours en Can-Am — Can-Am ·
   *   Ruta E · Jamao (4 h) (con la cascada)" or "Combos (dos actividades) — Buggy + Beach Day — ATV doble".
   */
  function messageTourName() {
    var tourName = messageText(tourSelect.options[tourSelect.selectedIndex]);
    if (!boatField.hidden) {
      tourName += ' — ' + messageText(boatSelect.options[boatSelect.selectedIndex]);
    }
    if (!comboField.hidden) {
      tourName += ' — ' + messageText(comboSelect.options[comboSelect.selectedIndex]);
    }
    if (!vehicleField.hidden) {
      tourName += ' — ' + messageText(vehicleSelect.options[vehicleSelect.selectedIndex]);
    }
    if (!routeField.hidden) {
      tourName += ' — ' + messageText(routeSelect.options[routeSelect.selectedIndex]);
    }
    if (!waterfallField.hidden) {
      tourName += ' (' + tm(waterfallActive() ? 'booking.msg.withWaterfall' : 'booking.msg.withoutWaterfall') + ')';
    }
    if (!ziplineField.hidden) {
      tourName += ' (' + tm(ziplineInput.checked ? 'booking.msg.withZipline' : 'booking.msg.withoutZipline') + ')';
    }
    return tourName;
  }

  /**
   * Writes the booking as a message (WhatsApp text or email body) in the message language (Spanish
   * or English). When the page is in another language (French, Italian) the message is in English
   * and ends with the visitor's language, so the team knows who they are talking to.
   * @returns {string} Message text.
   */
  function buildMessage() {
    var tourName = messageTourName();
    var result = currentQuote();
    var format = window.SitePrices.format;
    var priceLine = tm('booking.msg.toConfirm');
    if (result.state === 'priced' && result.price.extraPerPerson !== undefined) {
      priceLine = fill(tm(result.price.vehicles ? 'booking.msg.comboVehicle' : 'booking.msg.comboPerson'), {
        price: format(result.price.perVehicle || 0),
        base: format(result.price.basePerPerson || 0),
        baseTour: messageText(tourOption(comboBase().tableId)),
        second: format(result.price.secondPerPerson),
        tour: messageText(tourOption(comboSecond())),
        extra: format(result.price.extraPerPerson),
        total: format(result.price.total)
      });
    } else if (result.state === 'priced' && result.price.perPerson !== null) {
      priceLine = format(result.price.perPerson) + ' ' + tm('price.perPerson') + ', ' + tm('booking.msg.total') + ' ' + format(result.price.total);
    } else if (result.state === 'priced' && result.price.vehicles) {
      // With the waterfall the line names its price too, so the parts add up to the total; the transport has its own
      // line, which says it is in the total.
      priceLine = fill(tm(result.price.addonPerVehicle ? 'booking.msg.perVehicleAddon' : 'booking.msg.perVehicle'), {
        price: format(result.price.perVehicle), addon: format(result.price.addonPerVehicle || 0), total: format(totalWithTransfer(result))
      });
    } else if (result.state === 'priced') {
      priceLine = fill(tm('booking.msg.charter'), { total: format(totalWithTransfer(result)) });
    }
    var ship = form.elements.ship.value.trim();
    var peopleLine = '• ' + tm('booking.msg.people') + ': ' + people();

    var lines = [
      tm('booking.msg.greeting'),
      '',
      '• ' + tm('booking.msg.tour') + ': ' + tourName,
      '• ' + tm('booking.msg.date') + ': ' + formatDate(dateInput.value),
      peopleLine,
      '• ' + tm('booking.msg.price') + ': ' + priceLine,
      '• ' + tm('booking.msg.name') + ': ' + form.elements.name.value.trim()
    ];
    if (result.state === 'priced' && result.price.vehicles) {
      // Right after "People": how many vehicles that group books.
      lines.splice(lines.indexOf(peopleLine) + 1, 0,
        '• ' + tm('booking.msg.vehicles') + ': ' + result.price.vehicles);
    }
    if (!transferField.hidden) {
      var transfer = currentTransfer(people());
      var transferText = tm('booking.msg.transferNo');
      if (transfer.state === 'priced') transferText = fill(tm('booking.msg.transferYes'), { amount: format(transfer.amount) });
      if (transfer.state === 'quote') transferText = fill(tm('booking.msg.transferQuote'), { max: transfer.max });
      lines.splice(lines.length - 1, 0, '• ' + tm('booking.msg.transfer') + ': ' + transferText);
    }
    var depositAmount = window.SitePrices.deposit(priceTableId(), quotedTotal(result));
    var percent = window.SitePrices.depositPercent(priceTableId());
    if (depositAmount !== null) {
      var depositText = format(depositAmount) + (percent === null ? '' : ' (' + percent + '%)');
      lines.splice(lines.length - 1, 0, '• ' + tm('booking.msg.deposit') + ': ' + depositText);
    }
    if (ship) lines.push('• ' + tm('booking.msg.ship') + ': ' + ship);
    if (messageLanguage() !== language()) {
      lines.push('• ' + tm('booking.msg.clientLanguage') + ': ' + tm('lang.' + language()));
    }
    // Paid online: the message also carries the payment (amount, PayPal transaction, booking code).
    if (paidResult) lines = lines.concat([''], paidResult.lines);
    return lines.join('\n');
  }

  /**
   * Sets the group size, kept within the allowed range.
   * @param {number} count - Desired group size.
   * @returns {void}
   */
  function setPeople(count) {
    peopleInput.value = String(Math.min(MAX_PEOPLE, Math.max(MIN_PEOPLE, count)));
    if (hasTriedSubmit) renderFieldError('people', rules.people());
    renderEstimate();
  }

  // − / + buttons.
  form.addEventListener('click', function (event) {
    var button = event.target.closest('[data-step]');
    if (!button) return;
    var current = people();
    setPeople((isNaN(current) ? MIN_PEOPLE : current) + parseInt(button.getAttribute('data-step'), 10));
  });

  // Any change refreshes the estimate; after the first attempt, fields re-validate as typed.
  form.addEventListener('input', function (event) {
    var name = event.target.name;
    if (hasTriedSubmit && rules[name]) renderFieldError(name, rules[name]());
    if (hasTriedEmail && name === 'email') renderFieldError(name, emailError());
    if (statusKey) renderStatus(null);
    renderEstimate();
  });
  form.addEventListener('change', renderEstimate);

  /**
   * Subject of the booking email, in the message language.
   * @returns {string} E.g. "Reserva: City Tour Puerto Plata, 30 de diciembre de 2026".
   */
  function emailSubject() {
    return fill(tm('booking.msg.subject'), { tour: messageTourName(), date: formatDate(dateInput.value) });
  }

  /**
   * Opens the visitor's email app with the booking written as a new email to the business: only when Formspree
   * cannot be used. Line breaks go as CRLF, as mailto: links expect (RFC 6068).
   * @param {string} address - Business email address (from data-booking-email).
   * @param {string} message - Booking text from buildMessage().
   * @returns {void}
   */
  function openEmail(address, message) {
    window.location.href = 'mailto:' + address +
      '?subject=' + encodeURIComponent(emailSubject()) +
      '&body=' + encodeURIComponent(message.replace(/\n/g, '\r\n'));
  }

  /**
   * Checks the visitor's email. Not one of the rules: WhatsApp and PayPal do not need it.
   * @returns {string} Error key, or '' when it is valid.
   */
  function emailError() {
    return window.SiteFormspree.isEmail(emailInput.value) ? '' : 'booking.error.email';
  }

  /**
   * Marks the email button as waiting for Formspree, or ready.
   * @param {boolean} sending - True while the booking is on its way.
   * @returns {void}
   */
  function renderEmailButton(sending) {
    sendingEmail = sending;
    emailButton.setAttribute('aria-disabled', String(sending));
    if (emailLabel) emailLabel.textContent = t(sending ? 'booking.emailSending' : 'booking.emailSend');
  }

  /**
   * Says the booking reached the team. A paid booking keeps its code in view (the payment status goes away).
   * @param {string} address - The visitor's email, where the answer goes.
   * @returns {void}
   */
  function renderEmailSent(address) {
    var code = paidResult && paidResult.values.code;
    renderStatus(code ? 'booking.sentEmailPaid' : 'booking.sentEmail', 'success', { email: address, code: code || '' });
  }

  /**
   * "Book by email": once the booking is valid, shows the email field the first time; from then on, sends the
   * booking to the team through Formspree with the visitor's address as reply-to, and shows the outcome.
   * @returns {void}
   */
  function bookByEmail() {
    if (sendingEmail || !validate()) return;
    if (!emailEndpoint) {
      openEmail(emailButton.getAttribute('data-booking-email'), buildMessage());
      return;
    }
    if (emailStep.hidden) {
      emailStep.hidden = false;
      renderEmailButton(false);
      emailInput.focus();
      return;
    }
    hasTriedEmail = true;
    renderFieldError('email', emailError());
    if (emailError()) {
      emailInput.focus();
      return;
    }
    var fields = { _subject: emailSubject(), message: buildMessage(), email: emailInput.value.trim() };
    var booking = JSON.stringify(fields);
    if (booking === lastEmailSent) {
      renderEmailSent(fields.email);
      return;
    }
    renderEmailButton(true);
    window.SiteFormspree.send(emailEndpoint, fields).then(function (sent) {
      renderEmailButton(false);
      if (!sent) {
        renderStatus('booking.emailFailed', 'error');
        return;
      }
      lastEmailSent = booking;
      renderEmailSent(fields.email);
    });
  }

  /**
   * Validates every field before the booking leaves the form (WhatsApp, email or PayPal): shows the
   * errors from now on as the visitor types, and focuses the first invalid field.
   * @returns {boolean} True when the form is valid.
   */
  function validate() {
    hasTriedSubmit = true;
    renderStatus(null);
    var firstInvalid = validateAll();
    if (firstInvalid) firstInvalid.focus();
    return !firstInvalid;
  }

  /**
   * "Book on WhatsApp": validates the form and, when it is valid, opens WhatsApp with the booking written.
   * @returns {void}
   */
  function bookOnWhatsApp() {
    if (!validate()) return;
    window.SiteWhatsApp.open(buildMessage());
    // Once paid, "no status" shows the payment status, which keeps the booking code in view.
    renderStatus(paidResult ? null : 'booking.sent', 'success');
  }

  // Submit (the WhatsApp button, or Enter in a field) → WhatsApp; the email button, or Enter in its field → email.
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    bookOnWhatsApp();
  });
  if (emailButton) emailButton.addEventListener('click', bookByEmail);
  if (emailInput) {
    emailInput.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      bookByEmail();
    });
  }

  /**
   * Checks whether a select offers a value (compared as text, so URL input never reaches a selector).
   * @param {HTMLSelectElement} select - Field to look in.
   * @param {string|null} value - Option value.
   * @returns {boolean} True when an option has exactly that value.
   */
  function hasOption(select, value) {
    return Boolean(value) && Array.prototype.some.call(select.options, function (option) {
      return option.value === value;
    });
  }

  /**
   * Preselects a tour (and its boat, combo or Can-Am route) and refreshes the estimate. Ids the form does not
   * offer are ignored (the field keeps its value: the first one on page load).
   * @param {string|null} tourId - Tour option value, e.g. "damajagua".
   * @param {string|null} boatId - Boat option value, e.g. "libreterre".
   * @param {string|null} [comboId] - Combo option value, e.g. "city-buggy".
   * @param {string|null} [routeId] - Can-Am route option value, e.g. "route-b".
   * @returns {boolean} True when the form offers that tour (and it is now selected).
   */
  function preselect(tourId, boatId, comboId, routeId) {
    if (!hasOption(tourSelect, tourId)) return false;
    tourSelect.value = tourId;
    if (hasOption(boatSelect, boatId)) boatSelect.value = boatId;
    if (hasOption(comboSelect, comboId)) comboSelect.value = comboId;
    if (hasOption(routeSelect, routeId)) routeSelect.value = routeId;
    renderEstimate();
    return true;
  }

  /**
   * Preselects the tour named in the URL (?tour=<id>&boat=<id>&combo=<id>&route=<id>), as the port pages link here; when
   * the URL names none, the page's own tour (data-default-tour, e.g. on the catamaran page).
   * @returns {void}
   */
  function preselectFromUrl() {
    var holder = document.querySelector('[data-default-tour]');
    var tourId = null;
    var boatId = null;
    var comboId = null;
    var routeId = null;
    try {
      var params = new URLSearchParams(window.location.search);
      tourId = params.get('tour');
      boatId = params.get('boat');
      comboId = params.get('combo');
      routeId = params.get('route');
    } catch (error) {
      // Very old browsers without URLSearchParams: only the page default applies.
    }
    // A missing or unknown ?tour= falls back to the page's own tour (if it has one).
    if (!preselect(tourId, boatId, comboId, routeId) && holder) preselect(holder.getAttribute('data-default-tour'), boatId);
  }

  /**
   * Keeps a field on what the visitor is looking at in its picker (boat-tabs.js fires "boat-select" and
   * "route-select"), until the visitor chooses in the field themselves.
   * @param {HTMLSelectElement} select - Boat or route field.
   * @param {string} eventName - Event of its picker (detail.id = option value).
   * @returns {void}
   */
  function followPicker(select, eventName) {
    var chosenInForm = false;
    select.addEventListener('change', function () {
      chosenInForm = true;
    });
    document.addEventListener(eventName, function (event) {
      var id = event.detail && event.detail.id;
      if (chosenInForm || !hasOption(select, id)) return;
      select.value = id;
      renderEstimate();
    });
  }
  followPicker(boatSelect, 'boat-select');
  followPicker(routeSelect, 'route-select');

  // "Book this tour" / "Book this boat" / "Book this combo" / "Book this route" buttons preselect their tour (and
  // boat, combo or route); the link itself then scrolls to the form.
  document.addEventListener('click', function (event) {
    var button = event.target.closest('[data-book]');
    if (button) {
      preselect(button.getAttribute('data-book'), button.getAttribute('data-book-boat'),
        button.getAttribute('data-book-combo'), button.getAttribute('data-book-route'));
    }
  });

  /**
   * The booking as it stands, written in the message language, for the payment and the team's email.
   * @returns {{message: string, tour: string, date: string, dateIso: string, people: string, ship: string}} The
   *   full booking message, what is booked, the date spelled out and as YYYY-MM-DD, the group size ("4 personas")
   *   and the cruise ship as typed ('' when not given).
   */
  function snapshot() {
    var count = people();
    return {
      message: buildMessage(),
      tour: messageTourName(),
      date: formatDate(dateInput.value),
      dateIso: dateInput.value,
      people: count + ' ' + tm(count === 1 ? 'booking.person' : 'booking.persons'),
      ship: form.elements.ship.value.trim()
    };
  }

  /**
   * Records a completed online payment: the pay block hides for good (no second payment), the status
   * stays on screen while the visitor edits the form, and later WhatsApp or email messages carry the lines.
   * It is also kept in this tab's sessionStorage, so a reload shows it again instead of a second payment.
   * @param {{key: string, tone: 'success'|'error', values: Object<string, string>, lines: string[]}} result -
   *   Status text key, tone and {placeholders}, and the payment lines for the messages.
   * @param {{quiet?: boolean}} [options] - quiet: update the status without moving the focus (e.g. on page load).
   * @returns {void}
   */
  function markPaid(result, options) {
    paidResult = { key: result.key, tone: result.tone, values: result.values || {}, lines: result.lines || [] };
    try {
      window.sessionStorage.setItem(PAID_KEY, JSON.stringify(paidResult));
    } catch (error) {
      // Private mode or blocked storage: the payment is shown now, just not after a reload.
    }
    renderPayPal();
    renderStatus(null);
    if (options && options.quiet) return;
    statusElement.tabIndex = -1;
    statusElement.focus();
  }

  /**
   * Shows again a payment made earlier in this tab (the page was reloaded): its status, no pay block, and the
   * payment lines in later messages.
   * @returns {void}
   */
  function restorePaid() {
    var stored = null;
    try {
      stored = JSON.parse(window.sessionStorage.getItem(PAID_KEY) || 'null');
    } catch (error) {
      return;
    }
    if (!stored || typeof stored.key !== 'string' || stored.key.indexOf('booking.pay.') !== 0) return;
    paidResult = {
      key: stored.key,
      tone: stored.tone === 'error' ? 'error' : 'success',
      values: stored.values && typeof stored.values === 'object' ? stored.values : {},
      lines: Array.isArray(stored.lines) ? stored.lines.map(String) : []
    };
    renderPayPal();
    renderStatus(null);
  }

  /**
   * Shows a status from the PayPal checkout and brings it into view: on phones the status line sits under the
   * buttons, away from PayPal's.
   * @param {string|null} key - Translation key, or null.
   * @param {'success'|'error'|'info'} [tone] - Visual tone.
   * @param {Object<string, string|number>} [values] - Values of the text's {placeholders}.
   * @returns {void}
   */
  function checkoutStatus(key, tone, values) {
    renderStatus(key, tone, values);
    if (key && typeof statusElement.scrollIntoView === 'function') {
      statusElement.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  /**
   * Called by paypal-checkout.js once it runs: from then on the pay block may show. Without it (script missing
   * or failed) visitors never see a pay block with no buttons.
   * @returns {void}
   */
  function enablePayPal() {
    payPalEnabled = true;
    renderPayPal();
  }

  dateInput.min = todayInPuertoPlata();
  preselectFromUrl();
  renderEstimate();
  if (payConfig) restorePaid();

  // For paypal-checkout.js (loaded after this file).
  window.SiteBooking = {
    payConfig: function () {
      return payConfig && { clientId: payConfig.clientId, endpoint: payConfig.endpoint };
    },
    validate: validate,
    payment: payment,
    snapshot: snapshot,
    status: checkoutStatus,
    markPaid: markPaid,
    enablePayPal: enablePayPal,
    fill: fill,
    tm: tm
  };
})();
