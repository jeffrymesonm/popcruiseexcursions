/**
 * site.config.mjs — What the static build (tools/build.mjs) generates.
 *
 * - SITE: business data used by the structured data (JSON-LD) and llms.txt.
 * - PAGES: every page, its Spanish template in src/ and the URL path of each language version.
 *   The default language (English) is the x-default version; "/" is English.
 *   port = a cruise-port page (PORTS key); tour + textKey = a page about one tour (TOURS id; its H1
 *   is the dictionary key <textKey>.h1); legal + textKey = a legal page (privacy policy, booking terms;
 *   H1 <textKey>.h1): its JSON-LD is the page and its breadcrumbs only, and llms.txt links its English
 *   version under "Booking and policies". Templates link any page with {{page-url:<id>}}.
 * - TOURS: the tours as structured data shows them (names and descriptions come from the
 *   dictionaries, prices from the price tables of src/index.html and its partials: the boat tables are
 *   in src/partials/boats.html).
 * - PORTS: the cruise terminals that have a landing page.
 * Texts never live here: Spanish is in src/, the other languages in the dictionaries.
 */

/** Business data (priceRange is computed by the build from the price tables). */
export const SITE = {
  name: 'Puerto Plata Cruise Excursions',
  origin: 'https://popcruiseexcursions.com',
  phone: '+1-829-627-7733',
  phoneDisplay: '+1 (829) 627-7733',
  email: 'popcruiseexcursions@gmail.com',
  whatsappUrl: 'https://wa.me/18296277733',
  logo: 'assets/img/logo.webp',
  image: 'assets/img/og-image.jpg',
  /** Google Analytics measurement ID (public). assets/js/analytics.js loads it only for visitors who accept the notice. */
  analyticsId: 'G-XHK7MBLPXJ',
  /** Social and listing profiles (Facebook, Instagram, TripAdvisor, Google Business Profile) once they exist. */
  sameAs: [],
  /** Payment methods shown in the footer (schema.org paymentAccepted). Keep both in sync. */
  paymentAccepted: ['PayPal', 'Zelle', 'Cash App'],
  knowsLanguage: ['es', 'en'],
  areaServed: ['Puerto Plata', 'Amber Cove Cruise Port', 'Taíno Bay Cruise Port']
};

/** Open Graph locale of each language. */
export const LOCALES = { en: 'en_US', es: 'es_ES', fr: 'fr_FR', it: 'it_IT' };

/** Language names as each language writes itself (llms.txt links). */
export const LANGUAGE_NAMES = { en: 'English', es: 'Español', fr: 'Français', it: 'Italiano' };

/** Language of "/" and of every x-default alternate. */
export const DEFAULT_LANG = 'en';

/** Who the tours are for, per language (TouristTrip.touristType). */
export const AUDIENCE = { en: 'Cruise passengers', es: 'Pasajeros de crucero', fr: 'Croisiéristes', it: 'Crocieristi' };

/** Dictionary scripts, in load order (translations.js first: it creates window.SITE_TRANSLATIONS). */
export const DICTIONARY_FILES = [
  'assets/js/translations.js',
  'assets/js/translations-fr.js',
  'assets/js/translations-it.js',
  'src/i18n/ports.js',
  'src/i18n/catamaran.js',
  'src/i18n/legal.js'
];

/** Pages and their language versions (URL paths end in "/"; the file is <path>index.html). */
export const PAGES = [
  { id: 'home', template: 'src/index.html', versions: { en: '/', es: '/es/', fr: '/fr/', it: '/it/' } },
  {
    id: 'amber-cove',
    template: 'src/amber-cove.html',
    port: 'amber-cove',
    versions: { en: '/amber-cove-excursions/', es: '/es/excursiones-amber-cove/' }
  },
  {
    id: 'taino-bay',
    template: 'src/taino-bay.html',
    port: 'taino-bay',
    versions: { en: '/taino-bay-excursions/', es: '/es/excursiones-taino-bay/' }
  },
  {
    id: 'catamaran',
    template: 'src/catamaran.html',
    tour: 'catamaran',
    textKey: 'cat',
    versions: { en: '/puerto-plata-catamaran/', es: '/es/catamaran-puerto-plata/' }
  },
  {
    id: 'privacy',
    template: 'src/privacy.html',
    legal: true,
    textKey: 'privacy',
    versions: { en: '/privacy/', es: '/es/privacidad/' }
  },
  {
    id: 'booking-terms',
    template: 'src/booking-terms.html',
    legal: true,
    textKey: 'terms',
    versions: { en: '/booking-terms/', es: '/es/terminos-de-reserva/' }
  }
];

/**
 * Tours in page order. scope = price table id or data-tour group (null: priced on request);
 * stops = number of tours.city.stopN keys.
 */
export const TOURS = [
  { id: 'damajagua', scope: 'damajagua', image: 'assets/img/tour-damajagua.webp' },
  { id: 'city', scope: 'city', image: 'assets/img/tour-city.webp', stops: 7 },
  { id: 'horse', scope: 'horse', image: 'assets/img/tour-horse.webp' },
  { id: 'buggy', scope: 'buggy', image: 'assets/img/tour-buggy.webp' },
  { id: 'beach', scope: 'beach', image: 'assets/img/tour-beach.webp' },
  { id: 'canam', scope: 'canam', image: 'assets/img/tour-canam.webp' },
  { id: 'catamaran', scope: 'catamaran', image: 'assets/img/boat-libreterre.webp' }
];

/**
 * Cruise terminals with a landing page. key = prefix of their dictionary keys (port.<key>.*).
 * Amber Cove coordinates: Wikipedia (19°49′57″N 70°46′26″W), consistent with MarineLink to ~0.002°.
 * Taíno Bay: no reliable published coordinates found, so none are claimed.
 */
export const PORTS = {
  'amber-cove': { key: 'ac', name: 'Amber Cove Cruise Port', geo: { latitude: 19.8326, longitude: -70.7739 } },
  'taino-bay': { key: 'tb', name: 'Taíno Bay Cruise Port', geo: null }
};
