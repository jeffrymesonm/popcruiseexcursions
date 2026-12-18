/**
 * fake-dom.mjs — A tiny stand-in for the browser document, for running assets/js/prices.js in node tests
 * (prices-browser.test.mjs): it parses simple markup (the price tables) into elements and answers the selectors
 * prices.js uses. Supported: tag names, [attr], [attr="value"], :not(<one compound>), the descendant combinator
 * and comma lists. Not a general DOM: no other selectors, no live collections, no events.
 */

/** Tags that never have a closing tag. */
const VOID_TAGS = ['area', 'br', 'col', 'hr', 'img', 'input', 'link', 'meta', 'source', 'wbr'];

/**
 * Makes an element node.
 * @param {string} tag - Tag name, lowercase.
 * @param {Record<string, string>} attributes - Attribute values by name.
 * @param {object|null} parent - Parent node, or null for the document.
 * @returns {object} The element.
 */
function element(tag, attributes, parent) {
  const node = {
    nodeName: tag.toUpperCase(),
    tag,
    attributes,
    parent,
    childNodes: [],
    getAttribute: (name) => (Object.prototype.hasOwnProperty.call(attributes, name) ? attributes[name] : null),
    querySelectorAll: (selector) => descendants(node).filter((candidate) => matchesList(candidate, selector)),
    querySelector: (selector) => node.querySelectorAll(selector)[0] || null
  };
  Object.defineProperty(node, 'textContent', { get: () => node.childNodes.map((child) => child.textContent).join('') });
  return node;
}

/**
 * Every element under a node, in document order.
 * @param {object} node - Element or document.
 * @returns {object[]} The elements.
 */
function descendants(node) {
  return node.childNodes.filter((child) => child.tag).flatMap((child) => [child, ...descendants(child)]);
}

/**
 * Checks one compound selector (tag, [attr], [attr="value"], :not(...)) against an element.
 * @param {object} node - Element.
 * @param {string} compound - E.g. 'tbody', 'tr[data-option]:not([data-charge="extra"])'.
 * @returns {boolean} True when the element matches.
 */
function matchesCompound(node, compound) {
  const tag = compound.match(/^[a-zA-Z][a-zA-Z0-9]*/);
  if (tag && tag[0].toLowerCase() !== node.tag) return false;
  let rest = tag ? compound.slice(tag[0].length) : compound;
  while (rest) {
    const negation = rest.match(/^:not\(([^)]*)\)/);
    const attribute = rest.match(/^\[([\w-]+)(?:="([^"]*)")?\]/);
    if (negation) {
      if (matchesCompound(node, negation[1])) return false;
      rest = rest.slice(negation[0].length);
    } else if (attribute) {
      const value = node.getAttribute(attribute[1]);
      if (value === null || (attribute[2] !== undefined && value !== attribute[2])) return false;
      rest = rest.slice(attribute[0].length);
    } else {
      throw new Error(`fake-dom: unsupported selector "${compound}"`);
    }
  }
  return true;
}

/**
 * Checks a descendant selector ("table[data-prices] tbody tr td") against an element.
 * @param {object} node - Element.
 * @param {string[]} compounds - The selector's compounds, outermost first.
 * @returns {boolean} True when the element matches the last compound and its ancestors match the others in order.
 */
function matchesComplex(node, compounds) {
  if (!matchesCompound(node, compounds[compounds.length - 1])) return false;
  let remaining = compounds.length - 2;
  for (let ancestor = node.parent; ancestor && ancestor.tag && remaining >= 0; ancestor = ancestor.parent) {
    if (matchesCompound(ancestor, compounds[remaining])) remaining -= 1;
  }
  return remaining < 0;
}

/**
 * Checks a comma list of selectors against an element.
 * @param {object} node - Element.
 * @param {string} selector - Selector list.
 * @returns {boolean} True when any selector of the list matches.
 */
function matchesList(node, selector) {
  return selector.split(',').some((part) => matchesComplex(node, part.trim().split(/\s+/)));
}

/**
 * Parses markup into a document that answers querySelector / querySelectorAll.
 * @param {string} html - Markup (well-formed tags, double-quoted attributes).
 * @returns {{querySelector: Function, querySelectorAll: Function}} The document.
 */
export function fakeDocument(html) {
  const root = element('#document', {}, null);
  root.tag = null;
  let current = root;
  for (const [, closing, name, attrs, text] of html.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>|([^<]+)/g)) {
    if (text !== undefined) {
      current.childNodes.push({ nodeName: '#text', textContent: text });
    } else if (closing) {
      for (let node = current; node && node !== root; node = node.parent) {
        if (node.tag === name.toLowerCase()) {
          current = node.parent;
          break;
        }
      }
    } else {
      const attributes = {};
      for (const [, key, value] of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) attributes[key] = value === undefined ? '' : value;
      const node = element(name.toLowerCase(), attributes, current);
      current.childNodes.push(node);
      if (!VOID_TAGS.includes(node.tag) && !/\/\s*$/.test(attrs)) current = node;
    }
  }
  return { querySelector: root.querySelector, querySelectorAll: root.querySelectorAll };
}
