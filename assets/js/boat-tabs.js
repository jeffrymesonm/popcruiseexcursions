/**
 * boat-tabs.js — Pickers of the tour cards: the boats of card 07 ("Catamarán o yate privado") and the routes of
 * card 06 ("Tours en Can-Am").
 *
 * ARIA tabs pattern with automatic activation. A picker is a tab list with data-picker="<kind>" ("boat", "route"),
 * one tab per choice ([data-<kind>-tab="id"]) and one panel per choice in the same card ([data-<kind>-panel="id"]).
 * Selecting a tab shows its panel and hides the others. Photos and thumbnail strips named after a choice
 * ([data-photos="id"] / [data-shots="id"], see gallery.js) follow it too: each boat has its own; the Can-Am photos are
 * of the whole excursion and stay. Keyboard: ← / → (wrapping), Home and End.
 * The markup already shows the first choice, so nothing jumps while the page loads; without JS the
 * CSS hides the tabs and lists every panel, so the tabpanel roles are only added here. The booking
 * form is not touched here: each choice fires a bubbling "<kind>-select" event (detail.id = the choice)
 * that booking.js follows, and the "Reservar este barco" / "Reservar esta ruta" links preselect it there too.
 */
(function () {
  'use strict';

  /** Index change for each navigation key (Home/End are handled as absolute positions). */
  var STEP = { ArrowRight: 1, ArrowLeft: -1 };

  /**
   * Makes one picker work.
   * @param {HTMLElement} tablist - Element with data-picker.
   * @returns {void}
   */
  function setUpPicker(tablist) {
    var kind = tablist.getAttribute('data-picker');
    var tabAttribute = 'data-' + kind + '-tab';
    var panelAttribute = 'data-' + kind + '-panel';
    // Only this card: the other tour cards use the same gallery hooks (data-photos / data-shots).
    var card = tablist.closest('.tour-card') || document;
    var tabs = Array.prototype.slice.call(tablist.querySelectorAll('[' + tabAttribute + ']'));
    if (!tabs.length) return;
    var ids = tabs.map(function (tab) { return tab.getAttribute(tabAttribute); });
    var panels = card.querySelectorAll('[' + panelAttribute + ']');
    var photos = card.querySelectorAll('[data-photos]');
    var strips = card.querySelectorAll('[data-shots]');

    /**
     * Shows the elements that belong to one choice and hides those of the others (an element that belongs to
     * none, like the Can-Am photos, is left alone).
     * @param {NodeList} elements - Panels, photos or thumbnail strips.
     * @param {string} attribute - Attribute holding the id of the choice.
     * @param {string} id - Choice to show.
     * @returns {void}
     */
    function showOnly(elements, attribute, id) {
      Array.prototype.forEach.call(elements, function (element) {
        var owner = element.getAttribute(attribute);
        if (ids.indexOf(owner) > -1) element.hidden = owner !== id;
      });
    }

    /**
     * Selects a choice: updates the tabs (aria-selected, roving tabindex), panel and photos, and tells the
     * booking form (the "<kind>-select" event) when the visitor made the choice.
     * @param {HTMLElement} tab - Tab to select.
     * @param {boolean} moveFocus - Also move keyboard focus to the tab (keyboard navigation).
     * @param {boolean} byVisitor - The visitor chose it (click or key), not the initial setup.
     * @returns {void}
     */
    function select(tab, moveFocus, byVisitor) {
      var id = tab.getAttribute(tabAttribute);
      tabs.forEach(function (other) {
        var active = other === tab;
        other.setAttribute('aria-selected', active ? 'true' : 'false');
        other.tabIndex = active ? 0 : -1;
      });
      showOnly(panels, panelAttribute, id);
      showOnly(photos, 'data-photos', id);
      showOnly(strips, 'data-shots', id);
      if (moveFocus) tab.focus();
      if (byVisitor && typeof window.CustomEvent === 'function') {
        tablist.dispatchEvent(new CustomEvent(kind + '-select', { bubbles: true, detail: { id: id } }));
      }
    }

    tablist.addEventListener('click', function (event) {
      var tab = event.target.closest('[' + tabAttribute + ']');
      if (tab) select(tab, false, true);
    });

    tablist.addEventListener('keydown', function (event) {
      var index = tabs.indexOf(event.target.closest('[' + tabAttribute + ']'));
      if (index === -1) return;
      var next;
      if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = tabs.length - 1;
      else if (STEP[event.key]) next = (index + STEP[event.key] + tabs.length) % tabs.length;
      else return;
      event.preventDefault();
      select(tabs[next], true, true);
    });

    // Panels become tabpanels only now that their tabs work (without JS they are a plain list).
    Array.prototype.forEach.call(panels, function (panel) {
      var tab = tabs[ids.indexOf(panel.getAttribute(panelAttribute))];
      if (!tab) return;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', tab.id);
    });

    // Start from whatever the markup marks as selected (the first choice).
    select(tabs.filter(function (tab) { return tab.getAttribute('aria-selected') === 'true'; })[0] || tabs[0], false, false);
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-picker]'), setUpPicker);
})();
