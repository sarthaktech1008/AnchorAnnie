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
 * Same rules as placeFromLink() in app/format.js: "lat,lng" written in the link
 * itself, or ''. Only coordinates are trusted. A place NAME inside a link
 * ("q=Home") is not: Google would route to whatever it guesses that means.
 */
function geo_fromText(text) {
  let s = String(text || '').trim();
  if (!s) return '';
  try { s = decodeURIComponent(s.replace(/\+/g, ' ')); } catch (err) { /* keep raw */ }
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
 * Follows a Google Maps link's redirects until a URL carries coordinates.
 * Never reads the page itself: a Maps page with no place in its URL is centred
 * on wherever the REQUEST came from (Google's servers), which is how a random
 * location once got in. No coordinates in the URLs -> '' (the app then routes
 * by the typed address).
 */
function geo_resolve(url) {
  let current = String(url || '').trim();
  for (let hop = 0; hop <= GEO_MAX_HOPS; hop++) {
    if (!GEO_HOST.test(geo_host(current))) return '';
    const direct = geo_fromText(current);
    if (direct) return direct;
    let res;
    try {
      res = UrlFetchApp.fetch(current, { followRedirects: false, muteHttpExceptions: true });
    } catch (err) {
      console.warn('geo_resolve fetch failed', current, err && err.message);
      return '';
    }
    const code = res.getResponseCode();
    const headers = res.getAllHeaders();
    const next = headers.Location || headers.location;
    if (code >= 300 && code < 400 && next) {
      current = Array.isArray(next) ? next[0] : String(next);
      continue;
    }
    return '';
  }
  return '';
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
