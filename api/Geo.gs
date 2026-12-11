/**
 * Google Maps links -> a routable place ("lat,lng", or a place name).
 *
 * A full Maps link usually carries the pin (!3d…!4d…) or coordinates (@…,…).
 * A share link (maps.app.goo.gl/…) carries nothing until it is followed, and
 * a browser cannot follow it (no CORS), so the app asks this endpoint to.
 * Only Google hosts are fetched: this is not a general URL fetcher.
 */

const GEO_HOST = /^(?:[a-z0-9-]+\.)*(?:google\.[a-z.]{2,6}|goo\.gl|g\.co)$/i;
const GEO_MAX_URLS = 30;
const GEO_MAX_HOPS = 6;

/**
 * Same rules as placeFromLink() in app/format.js. What a Maps link points at:
 *   1. coordinates written in it ("lat,lng"), best;
 *   2. else the place Google itself wrote into it: the /maps/place/<text>/ part
 *      (a business name or a full street address), or an address-like ?q=.
 * The phone app's share links for an ADDRESS carry no coordinates at all, only
 * that text, so (2) is what makes such a home link work. '' when neither.
 */
function geo_fromText(text) {
  return geo_coords(text) || geo_placeText(text);
}

function geo_decode(text) {
  let s = String(text || '').trim();
  try { s = decodeURIComponent(s.replace(/\+/g, ' ')); } catch (err) { /* keep raw */ }
  return s;
}

function geo_coords(text) {
  const s = geo_decode(text);
  if (!s) return '';
  const num = '(-?\\d{1,3}\\.\\d+)';
  const tries = [
    '!3d' + num + '!4d' + num,                                         // the place's own pin
    '[?&](?:q|query|destination|daddr|ll)=' + num + ',\\s*' + num,     // ?q=20.29,85.82
    '/maps/(?:place|search)/' + num + ',\\s*' + num,                   // /maps/search/20.29,85.82
    '@' + num + ',' + num,                                             // map centred on it
    '^' + num + ',\\s*' + num + '$'                                    // typed coordinates
  ];
  for (let i = 0; i < tries.length; i++) {
    const m = new RegExp(tries[i]).exec(s);
    if (m) return geo_pair(m[1], m[2]);
  }
  return '';
}

function geo_placeText(text) {
  const s = geo_decode(text);
  let m = /\/maps\/place\/([^/@?#]+)/.exec(s);
  if (m && m[1].trim().length > 2) return m[1].trim();
  // ?q= only when it reads like an address ("Plot 12, Saheed Nagar"), never a bare label like "Home".
  m = /[?&](?:q|query)=([^&#]+)/.exec(s);
  if (m && m[1].indexOf(',') > 0) return m[1].trim();
  return '';
}

function geo_pair(lat, lng) {
  const a = Number(lat), b = Number(lng);
  if (!isFinite(a) || !isFinite(b) || Math.abs(a) > 90 || Math.abs(b) > 180) return '';
  return a + ',' + b;
}

function geo_host(url) {
  const m = /^https?:\/\/([^/:?#]+)/i.exec(String(url || ''));
  return m ? m[1] : '';
}

/**
 * Follows a Google Maps link's redirects. Coordinates in any of the URLs win;
 * otherwise the place text Google put in them (see geo_placeText). Never reads
 * the page itself: a Maps page is centred on wherever the REQUEST came from
 * (Google's servers), which is how a random start point once got in.
 */
function geo_resolve(url) {
  let current = String(url || '').trim();
  let text = '';
  for (let hop = 0; hop <= GEO_MAX_HOPS; hop++) {
    if (!GEO_HOST.test(geo_host(current))) break;
    const coords = geo_coords(current);
    if (coords) return coords;
    text = geo_placeText(current) || text;
    let res;
    try {
      res = UrlFetchApp.fetch(current, { followRedirects: false, muteHttpExceptions: true });
    } catch (err) {
      console.warn('geo_resolve fetch failed', current, err && err.message);
      break;
    }
    const code = res.getResponseCode();
    const headers = res.getAllHeaders();
    const next = headers.Location || headers.location;
    if (code >= 300 && code < 400 && next) {
      current = Array.isArray(next) ? next[0] : String(next);
      continue;
    }
    break;
  }
  return text;
}

/** { url: place } for each url; '' where nothing could be found. */
function geo_resolveAll(urls) {
  const out = {};
  (Array.isArray(urls) ? urls : []).slice(0, GEO_MAX_URLS).forEach(function (u) {
    const url = util_text(u, 2000);
    if (!url || url in out) return;
    out[url] = /^https?:\/\//i.test(url) ? geo_resolve(url) : '';
  });
  return out;
}
