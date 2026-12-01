'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const compression = require('compression');
const helmet = require('helmet');
const cfg = require('./config');
const makeProxy = require('./proxy');
const backend = require('./backend');

const rootDir = fs.existsSync(path.join(process.cwd(), 'views')) ? process.cwd() : path.join(__dirname, '..');
const app = express();
app.disable('x-powered-by');
if (cfg.isProd) app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', path.join(rootDir, 'views'));
app.set('view cache', true);
app.set('etag', 'strong');

// Health check sits before hostGuard so AWS ALB / ECS target-group checks using container IPs succeed.
app.get('/healthz', (req, res) => res.json({ ok: true }));

app.use((req, res, next) => {
  const host = (req.headers.host || '').toLowerCase();
  if (!cfg.allowedHosts.includes(host)) return res.status(421).type('text').send('Misdirected request');
  if (host !== cfg.canonicalHost && (req.method === 'GET' || req.method === 'HEAD')) return res.redirect(308, cfg.origin + req.originalUrl);
  next();
});
app.use(helmet({
  contentSecurityPolicy: { useDefaults: false, directives: {
    'default-src': ["'self'"], 'script-src': ["'self'", 'https://cdn.jsdelivr.net'], 'style-src': ["'self'"], 'img-src': ["'self'", 'data:'], 'font-src': ["'self'"], 'connect-src': ["'self'"],
    'frame-src': ["'none'"], 'form-action': ["'self'", 'https://accounts.google.com'], 'object-src': ["'none'"], 'base-uri': ["'self'"], 'frame-ancestors': ["'none'"],
    ...(cfg.isProd ? { 'upgrade-insecure-requests': [] } : {}) } },
  crossOriginEmbedderPolicy: false, referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
}));
app.use((req, res, next) => { res.set('X-Robots-Tag', 'noindex, nofollow'); next(); });
app.use(compression({ threshold: 512 }));

// Only /api and /auth are proxied (the dashboard has no storefront media).
app.use(['/api', '/auth', '/media/u', '/media/p', '/media/r'], makeProxy(cfg.backendUrl)); // /media/* = real & uploaded product photos shown in the dashboard

const pub = path.join(rootDir, 'public');
const assetV = (() => {
  const h = crypto.createHash('md5');
  try {
    for (const d of ['css', 'js']) for (const f of fs.readdirSync(path.join(pub, d)).sort()) h.update(fs.statSync(path.join(pub, d, f)).mtimeMs + f);
  } catch (_) { h.update('v1'); }
  return h.digest('hex').slice(0, 8);
})();
const longCache = cfg.isProd ? { maxAge: '365d', immutable: true } : { maxAge: 0 };
app.use('/css', express.static(path.join(pub, 'css'), longCache));
app.use('/js', express.static(path.join(pub, 'js'), longCache));
app.get('/favicon.svg', (req, res) => res.type('image/svg+xml').set('Cache-Control', 'public, max-age=604800').send(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#0a0908"/><text x="32" y="43" text-anchor="middle" font-family="Georgia,serif" font-size="34" fill="#c9a45c">E</text></svg>'));
app.get('/favicon.ico', (req, res) => res.redirect(301, '/favicon.svg'));

const inr = (n) => '₹' + Number(n).toLocaleString('en-IN');
const TABS = ['reports', 'products', 'new', 'edit', 'orders', 'users', 'emails'];
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const safeNext = (n) => (typeof n === 'string' && n.length <= 300 && n.startsWith('/') && !n.startsWith('//') && !n.includes('\\') && !/[\u0000-\u001f]/.test(n) ? n : '/');

function view(res, name, ctx, data) {
  const c = ctx || backend.ANON_CTX;
  res.render(name, { v: assetV, inr, storeUrl: cfg.storeUrl, user: c.user, csrf: c.csrf, cfg: c.cfg, ...data });
}

app.get('/login', wrap(async (req, res) => {
  const r = await backend.call(req, res, '/api/me');
  if (r.status >= 400 || !r.json.ctx) { const e = new Error(r.json.error || 'Backend error'); e.status = r.status >= 400 ? r.status : 502; throw e; }
  const d = r.json;
  if (d.ctx.user && d.ctx.user.role === 'admin') return res.redirect(safeNext(req.query.next));
  const errs = { not_configured: 'Google sign-in is not set up on this server yet.', expired: 'That sign-in attempt expired (or your browser blocked cookies). Please try again.',
    csrf: 'Your sign-in form session expired or origin was rejected. Refresh and try again (ensure DASHBOARD_ORIGIN matches on the backend).',
    unverified: 'Your Google email is not verified.', failed: 'Google sign-in failed. Please try again.', access_denied: 'Sign-in was cancelled.',
    bad_client: 'Google rejected this site’s credentials. The site owner needs to check the Google client ID and secret.',
    invalid_request: 'Google could not start the sign-in. Please try again.', redirect_uri_mismatch: 'Google sign-in is misconfigured (redirect URI mismatch).',
    badcreds: 'Wrong username or password.', locked: 'Too many attempts. Please wait a few minutes.', pw_not_configured: 'Password sign-in is not set up.' };
  view(res, 'login', d.ctx, { title: 'Sign in — EternalHouse Admin', next: safeNext(req.query.next), error: errs[req.query.e] || (req.query.e ? 'Sign-in error.' : ''),
    notAdmin: !!d.ctx.user, redirectUri: d.ctx.cfg.redirectUris && d.ctx.cfg.redirectUris.dashboard });
}));

app.get('/', wrap(async (req, res) => {
  const tab = TABS.includes(req.query.tab) ? req.query.tab : 'reports';
  let path = `/api/admin/${tab}`;
  if (tab === 'products' && req.query.q) path += '?q=' + encodeURIComponent(String(req.query.q).slice(0, 60));
  if (tab === 'reports') path += '?days=' + encodeURIComponent(String(req.query.days || '30').slice(0, 3));
  if (tab === 'new') path = '/api/admin/meta';
  if (tab === 'edit') path = '/api/admin/product/' + encodeURIComponent(String(req.query.id || '0').replace(/\D/g, '').slice(0, 9) || '0');
  const r = await backend.call(req, res, path);
  if (r.status === 401) return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
  if (r.status === 403) return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl)); // signed in but not an admin → login page explains
  if (r.status >= 400) { const e = new Error(r.json.error || 'Backend error'); e.status = r.status; throw e; }
  view(res, 'admin', r.json.ctx, { title: 'Control room — EternalHouse', tab, data: r.json, TABS });
}));

app.use((req, res) => view(res.status(404), 'error', null, { title: 'Not found', status: 404, message: 'Page not found.' }));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = err.status || (err.name === 'TimeoutError' || /fetch failed|ECONNREFUSED/.test(err.message + (err.cause || '')) ? 503 : 500);
  if (status >= 500) console.error('[error]', err.message, err.cause ? `(${err.cause.code || err.cause.message})` : '');
  if (res.headersSent) return res.destroy();
  view(res.status(status), 'error', null, { title: 'Error', status, message: status === 503 ? 'The backend is unreachable. Retry in a moment.' : status === 404 ? 'Not found — that product or page does not exist.' : 'Something went wrong.' });
});

if (require.main === module) {
  const server = app.listen(cfg.port, () => console.log(`EternalHouse Dashboard listening on ${cfg.origin} → backend ${cfg.backendUrl} (${cfg.isProd ? 'production' : 'development'})`));
  const stop = () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(1), 5000).unref(); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
module.exports = app;
