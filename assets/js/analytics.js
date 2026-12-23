/**
 * analytics.js — Visit statistics with Google Analytics, only for visitors who say yes.
 *
 * The notice ([data-consent], hidden in the page) asks once; the answer stays in the browser. Until
 * the answer is yes, nothing is requested from Google. The button in the footer
 * ([data-consent-open]) shows the notice again: a no after a yes stops the statistics and deletes
 * their cookies. The notice never covers the hero's buttons: where both would share the same place (small
 * phones), it waits out of sight until the visitor scrolls.
 *
 * Google may use the data for statistics only: everything to do with ads is denied here. Statistics
 * run on the published domain alone (data-host), so local previews never count as visits; the
 * notice works everywhere. What this file does is described in src/privacy.html: change both.
 *
 * Bookings: booking.js announces each one with the "booking:sent" event, which carries the channel and
 * nothing else; it is counted as booking_whatsapp, booking_email or booking_paypal (a deposit paid online).
 * What the visitor wrote never goes to Google. Google's own tag records the links a visitor clicks, address included, so a link that
 * carries a booking must never be clicked inside the page (whatsapp.js).
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'site-statistics';
  var notice = document.querySelector('[data-consent]');
  if (!notice) return;

  var id = notice.getAttribute('data-id');
  var isLive = window.location.hostname === notice.getAttribute('data-host');
  var openers = Array.prototype.slice.call(document.querySelectorAll('[data-consent-open]'));
  var isRunning = false;
  var returnTo = null;
  var heroActions = document.querySelector('.hero__actions');
  var heroWatch = null;

  /**
   * The answer given before, if any.
   * @returns {string|null} 'yes', 'no' or null.
   */
  function savedAnswer() {
    try {
      return window.localStorage.getItem(STORAGE_KEY);
    } catch (error) {
      return null; // storage blocked: the notice asks again on the next page
    }
  }

  /**
   * Remembers the answer.
   * @param {string} answer - 'yes' or 'no'.
   * @returns {void}
   */
  function saveAnswer(answer) {
    try {
      window.localStorage.setItem(STORAGE_KEY, answer);
    } catch (error) {
      // Storage blocked: the answer holds for this page only.
    }
  }

  /**
   * Loads Google Analytics and counts this page.
   * @returns {void}
   */
  function start() {
    if (!isLive) return;
    window['ga-disable-' + id] = false;
    if (isRunning) return;
    isRunning = true;

    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('consent', 'default', {
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied'
    });
    window.gtag('js', new Date());
    window.gtag('config', id, { allow_google_signals: false, allow_ad_personalization_signals: false });

    var script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(id);
    document.head.appendChild(script);
  }

  /**
   * Stops the statistics on this page and deletes the cookies they left (_ga and _ga_<id>).
   * @returns {void}
   */
  function stop() {
    window['ga-disable-' + id] = true;
    document.cookie.split(';').forEach(function (cookie) {
      var name = cookie.split('=')[0].trim();
      if (name !== '_ga' && name.indexOf('_ga_') !== 0) return;
      ['', '; domain=.' + window.location.hostname].forEach(function (domain) {
        document.cookie = name + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/' + domain;
      });
    });
  }

  /**
   * Shows the notice, out of sight (.is-waiting) while the hero's buttons are where it goes.
   * @returns {void}
   */
  function show() {
    notice.hidden = false;
    if (!heroActions || !window.IntersectionObserver) return;
    notice.classList.add('is-waiting'); // the watch answers at once, before the notice is painted
    keepClear();
    window.addEventListener('load', keepClear); // the site's font may have changed the notice's height
    window.addEventListener('resize', keepClear);
  }

  /**
   * Watches the strip of the screen from the notice's top edge down, and hides the notice while the hero's
   * buttons are in it. Called again when the place may have changed (phones also resize as their address bar
   * hides), always leaving the notice as it is until the new watch answers.
   * @returns {void}
   */
  function keepClear() {
    if (heroWatch) heroWatch.disconnect();
    heroWatch = new window.IntersectionObserver(function (entries) {
      notice.classList.toggle('is-waiting', entries[entries.length - 1].isIntersecting);
    }, { rootMargin: -Math.max(0, notice.offsetTop - 8) + 'px 0px 0px 0px' });
    heroWatch.observe(heroActions);
  }

  /**
   * Closes the notice and stops watching the hero's buttons.
   * @returns {void}
   */
  function hide() {
    window.removeEventListener('load', keepClear);
    window.removeEventListener('resize', keepClear);
    if (heroWatch) heroWatch.disconnect();
    heroWatch = null;
    notice.classList.remove('is-waiting');
    notice.hidden = true;
  }

  Array.prototype.forEach.call(notice.querySelectorAll('[data-consent-answer]'), function (button) {
    button.addEventListener('click', function () {
      var answer = button.getAttribute('data-consent-answer');
      saveAnswer(answer);
      if (answer === 'yes') start();
      else stop();
      hide();
      if (returnTo) returnTo.focus({ preventScroll: true });
      returnTo = null;
    });
  });

  window.addEventListener('booking:sent', function (event) {
    if (!isRunning || window['ga-disable-' + id]) return;
    window.gtag('event', 'booking_' + event.detail.channel);
  });

  openers.forEach(function (opener) {
    opener.parentElement.hidden = false; // without JavaScript there is nothing to set
    opener.addEventListener('click', function () {
      returnTo = opener;
      hide();
      notice.hidden = false;
      notice.querySelector('[data-consent-answer]').focus({ preventScroll: true });
    });
  });

  var answer = savedAnswer();
  if (answer === 'yes') {
    start();
  } else if (answer !== 'no') {
    show();
  }
})();
