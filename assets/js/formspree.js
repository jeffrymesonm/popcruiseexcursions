/**
 * formspree.js — Sends a form to the team's inbox through Formspree (https://formspree.io), without opening the
 * visitor's email app. Shared by the two places that email a booking: "Book by email" (booking.js) and a tour paid
 * with PayPal (paypal-checkout.js). Loaded before both. Nothing is sent until one of them calls send(), and nothing is logged.
 * The form address lives in the booking form (data-formspree-endpoint, src/partials/booking.html).
 * Exposes window.SiteFormspree (tested in tools/test/formspree.test.mjs).
 */
(function () {
  'use strict';

  /** How long to wait for Formspree before treating the email as failed. */
  var TIMEOUT_MS = 15000;
  /** Address of a Formspree form: anything else is refused, so a typo never posts a booking elsewhere. */
  var ENDPOINT = /^https:\/\/formspree\.io\/f\/[A-Za-z0-9_-]+$/;
  /** One @, no spaces and a domain with a dot: catches typos, the mail server has the last word. */
  var EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[^\s@.]{2,}$/;

  /**
   * Reads the Formspree address of an element.
   * @param {HTMLElement|null} element - Element with data-formspree-endpoint.
   * @returns {string|null} The address, or null when missing or malformed.
   */
  function endpoint(element) {
    var value = ((element && element.getAttribute('data-formspree-endpoint')) || '').trim();
    return ENDPOINT.test(value) ? value : null;
  }

  /**
   * Checks whether a text looks like an email address (spaces around it are fine).
   * @param {string} value - What the visitor typed.
   * @returns {boolean} True for "name@domain.tld".
   */
  function isEmail(value) {
    return EMAIL.test(String(value).trim());
  }

  /**
   * POSTs an email to Formspree. keepalive lets the request finish if the visitor closes the tab right away. The
   * fields go form-encoded (Formspree accepts it) with only an Accept header: a CORS "simple" request, so there is
   * no preflight, which some browsers have refused for keepalive requests. Empty fields are left out.
   * @param {string} address - Formspree address (endpoint()).
   * @param {Object<string, string>} fields - Formspree fields: _subject, message, and email (the reply-to address).
   * @returns {Promise<boolean>} True when Formspree accepted it; false on any error, refusal or timeout.
   */
  function send(address, fields) {
    if (typeof fetch !== 'function') return Promise.resolve(false);
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, TIMEOUT_MS) : null;
    var body = new URLSearchParams();
    Object.keys(fields).forEach(function (field) {
      if (fields[field] != null && fields[field] !== '') body.append(field, fields[field]);
    });
    return fetch(address, {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: body,
      keepalive: true,
      signal: controller ? controller.signal : undefined
    }).then(function (response) {
      return response.ok;
    }, function () {
      return false;
    }).then(function (sent) {
      if (timer) clearTimeout(timer);
      return sent;
    });
  }

  window.SiteFormspree = { endpoint: endpoint, isEmail: isEmail, send: send };
})();
