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

/** Same rules as placeFromLink() in app/format.js. '' when nothing usable. */
function geo_fromText(text) {
  let s = String(text || '').trim();
  if (!s) return '';
  try { s = decodeURIComponent(s.replace(/\+/g, ' ')); } catch (err) { /* keep raw */ }
  const num = '(-?\\d{1,3}\\.\\d+)';
  let m = new RegExp('!3d' + num + '!4d' + num).exec(s);
  if (m) return geo_pair(m[1], m[2]);
  m = new RegExp('[?&](?:q|query|destination|daddr|ll|center)=' + num + ',\\s*' + num).exec(s);
  if (m) return geo_pair(m[1], m[2]);
  m = new RegExp('@' + num + ',' + num).exec(s);
  if (m) return geo_pair(m[1], m[2]);
  m = new RegExp('^' + num + ',\\s*' + num + '$').exec(s);
  if (m) return geo_pair(m[1], m[2]);
  m = /[?&](?:q|query)=([^&#]+)/.exec(s);
  if (m && m[1].trim()) return m[1].trim();
  m = /\/maps\/place\/([^/@?#]+)/.exec(s);
  if (m && m[1].trim()) return m[1].trim();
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

/** Follows a Google Maps link's redirects until something routable shows up. */
function geo_resolve(url) {
  let current = String(url || '').trim();
  for (let hop = 0; hop <= GEO_MAX_HOPS; hop++) {
    if (!GEO_HOST.test(geo_host(current))) return '';
    const direct = geo_fromText(current);
    if (direct && /^-?\d/.test(direct)) return direct; // coordinates: done
    let res;
    try {
      res = UrlFetchApp.fetch(current, { followRedirects: false, muteHttpExceptions: true });
    } catch (err) {
      console.warn('geo_resolve fetch failed', current, err && err.message);
      return direct;
    }
    const code = res.getResponseCode();
    const headers = res.getAllHeaders();
    const next = headers.Location || headers.location;
    if (code >= 300 && code < 400 && next) {
      current = Array.isArray(next) ? next[0] : String(next);
      continue;
    }
    if (code === 200) {
      const body = res.getContentText().slice(0, 500000);
      const m = /!3d(-?\d{1,3}\.\d+)!4d(-?\d{1,3}\.\d+)/.exec(body) ||
        /center=(-?\d{1,3}\.\d+)%2C(-?\d{1,3}\.\d+)/.exec(body);
      if (m) return geo_pair(m[1], m[2]);
    }
    return direct;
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
