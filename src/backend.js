'use strict';
// Server-side calls to the backend's JSON page-data endpoints. The visitor's cookies are forwarded and any cookie the
// backend sets (CSRF/session) is passed straight back to the visitor.
const cfg = require('./config');

const ANON_CTX = { user: null, cartCount: 0, csrf: '', cfg: { devLogin: false, googleConfigured: false, paymentMode: 'stripe', isProd: cfg.isProd, stripe: false, stripeTest: false, redirectUri: '', redirectUris: {} } };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// FIX: a briefly busy database answers 503 + Retry-After; retry GETs quietly instead of showing an error page.
async function call(req, res, path) {
  let r;
  for (let attempt = 0; ; attempt++) {
    try {
      r = await fetch(cfg.backendUrl + path, {
        headers: { cookie: req.headers.cookie || '', accept: 'application/json', 'x-forwarded-proto': req.protocol, 'x-forwarded-for': req.ip || '' },
        redirect: 'manual', signal: AbortSignal.timeout(25000),
      });
    } catch (e) {
      if (attempt >= 1) throw e;
      await sleep(400); continue;
    }
    if ((r.status === 503 || r.status === 502) && attempt < 2) { await r.arrayBuffer().catch(() => {}); await sleep(500 * (attempt + 1)); continue; }
    break;
  }
  const cookies = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
  if (cookies.length) res.append('Set-Cookie', cookies);
  const json = await r.json().catch(() => ({}));
  return { status: r.status, json };
}

module.exports = { call, ANON_CTX };
