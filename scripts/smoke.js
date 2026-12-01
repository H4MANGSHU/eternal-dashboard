'use strict';
/** npm test — boots this app against a tiny STUB backend (no database needed) and checks auth gating, rendering and the proxy. */
const http = require('http');
const BE = 14001, PORT = 13001;
process.env.BACKEND_URL = `http://localhost:${BE}`; process.env.DASHBOARD_ORIGIN = `http://localhost:${PORT}`; process.env.PORT = String(PORT); process.env.STORE_URL = 'http://localhost:3000';
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) { pass++; console.log('  ✓', n, x ? `(${x})` : ''); } else { fail++; console.log('  ✗', n, x ? `— ${x}` : ''); } };

const admin = { id: 'u1', email: 'boss@example.com', name: 'Boss', role: 'admin' };
const ctx = (user) => ({ user, cartCount: 0, csrf: 'b'.repeat(48), cfg: { devLogin: true, adminPasswordLogin: true, googleConfigured: true, paymentMode: 'mock', isProd: false, redirectUri: '', redirectUris: { ui: 'http://localhost:3000/auth/google/callback', dashboard: 'http://localhost:3001/auth/google/callback' } } });
const days = Array.from({ length: 14 }, (_, i) => ({ day: new Date(Date.now() - (13 - i) * 864e5).toISOString().slice(0, 10), revenue: i * 100, orders: i }));
const DATA = {
  reports: { days: 14, cur: { revenue: 5000, orders: 5, units: 9, aov: 1000 }, prev: { revenue: 2500, orders: 2, units: 3 }, delta: { revenue: 100, orders: 150, units: 200 }, all: { revenue: 9000, orders: 8 },
    st: [{ status: 'paid', n: 5 }], top: [{ id: 1, name: 'Piece', brand: 'Maison', units: 3, revenue: 900 }], cats: [{ category: 'Dress', units: 3, revenue: 900 }, { category: 'Footwear', units: 1, revenue: 300 }],
    states: [{ state: 'Assam', orders: 2, revenue: 700 }], low: [{ id: 1, name: 'Piece', brand: 'Maison', stock: 2 }], daily: days, recent: [{ order_no: 'EH-1', status: 'paid', total: 299, created_at: new Date().toISOString(), email: 'a@b.c' }],
    customers: 4, newCustomers: 2, products: { n: 10, sold_out: 1 }, todo: { to_pack: 2, awaiting_payment: 1 }, mails: [{ status: 'sent', n: 3 }] },
  meta: { brands: ['Maison'], subcats: ['Maxi'], cats: ['Dress', 'Outfit', 'Footwear', 'Accessory'], genders: ['Women', 'Men', 'Unisex'] },
  products: { rows: [{ id: 1, name: 'Piece', brand: 'Maison', category: 'Footwear', price_inr: 299, stock: 4, active: true }], q: '', total: 1, lim: 150 },
  orders: { rows: [{ id: 'o1', order_no: 'EH-1', status: 'paid', total: 299, created_at: new Date().toISOString(), payment_provider: 'stripe', provider_payment_id: 'pi_1', ship_to: { name: 'A', line1: 'x', city: 'Guwahati', state: 'AS', pin: '781001', phone: '9' }, email: 'a@b.c', units: 1 }] },
  users: { rows: [{ id: 'u1', email: 'boss@example.com', name: 'Boss', role: 'admin', created_at: new Date().toISOString(), last_login: null }] },
  emails: { rows: [{ id: 1, to_email: 'a@b.c', subject: 'Hi', kind: 'welcome', status: 'sent', error: null, created_at: new Date().toISOString() }] },
};
const seen = [];
const stub = http.createServer((req, res) => {
  const role = /as=admin/.test(req.headers.cookie || '') ? admin : /as=cust/.test(req.headers.cookie || '') ? { ...admin, role: 'customer' } : null;
  seen.push(req.url);
  const j = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const u = req.url.split('?')[0];
  if (u === '/api/me') return j(200, { ctx: ctx(role) });
  const m = u.match(/^\/api\/admin\/(\w+)$/);
  if (m && DATA[m[1]]) return role ? (role.role === 'admin' ? j(200, { ctx: ctx(role), ...DATA[m[1]] }) : j(403, { error: 'Admins only' })) : j(401, { error: 'Please sign in' });
  if (u === '/api/admin/products/1' && req.method === 'POST') return j(200, { ok: true });
  if (u === '/api/admin/product/1/delete' && req.method === 'POST') return j(200, { ok: true, mode: 'deleted' });
  if (u === '/auth/admin-login' && req.method === 'POST') return j(403, { error: 'Invalid CSRF token' });
  if (u === '/api/admin/product/5' && req.method === 'GET') return role ? j(200, { ctx: ctx(role), p: { id: 5, name: 'Rose Dress', brand: 'Maison', category: 'Dress', subcategory: '', gender: 'Women', price_inr: 1499, stock: 3, active: true, description: 'Soft crepe', sizes: 'S, M', color: 'Rose', material: '', images: ['/media/u/7'] }, ...DATA.meta }) : j(401, { error: 'Please sign in' });
  j(404, { error: 'Not found' });
});

(async () => {
  await new Promise((r) => stub.listen(BE, r));
  const app = require('../src/server.js'); const srv = app.listen(PORT);
  const get = (p, cookie) => fetch(`http://localhost:${PORT}${p}`, { redirect: 'manual', headers: cookie ? { cookie } : {} });
  try {
    const a = await get('/'); ok('anonymous → /login?next=', a.status === 302 && a.headers.get('location') === '/login?next=%2F');
    const c = await get('/?tab=orders', 'as=cust'); ok('signed-in non-admin → /login', c.status === 302 && /^\/login/.test(c.headers.get('location')));
    const lc = await (await get('/login', 'as=cust')).text(); ok('…and the login page says they are not an admin', /not an admin/.test(lc));
    const l = await (await get('/login')).text(); ok('login page: Google login removed from admin dashboard', !/\/auth\/google\?app=dashboard/.test(l) && /Admin Sign In/.test(l) && /auth-split/.test(l));
    ok('login page: username/password form posts to /auth/admin-login', /action="\/auth\/admin-login"/.test(l) && /name="username"/.test(l) && /type="password"/.test(l));
    ok('login error messages', /Wrong username or password/.test(await (await get('/login?e=badcreds')).text()));
    ok('pw_only error renders cleanly', /administrator username and password/.test(await (await get('/login?e=pw_only')).text()));
    ok('csrf error message renders cleanly', /origin was rejected/.test(await (await get('/login?e=csrf')).text()));
    ok('header search inventory bar is removed', !/Search inventory/.test(l));
    const csrfPost = await fetch(`http://localhost:${PORT}/auth/admin-login`, { method: 'POST', redirect: 'manual', headers: { accept: 'text/html', 'content-type': 'application/x-www-form-urlencoded' }, body: 'username=x&password=y' });
    ok('form POST /auth/admin-login 403 redirects to /login?e=csrf', csrfPost.status === 303 && csrfPost.headers.get('location') === '/login?e=csrf');
    for (const t of ['reports', 'products', 'new', 'edit&id=5', 'orders', 'users', 'emails']) { const r = await get('/?tab=' + t, 'as=admin'); const h = await r.text(); ok(`admin tab "${t}" renders`, r.status === 200 && /Inventory &amp; Admin/.test(h) && !/undefined|NaN/.test(h)); }
    const rep = await (await get('/?tab=reports', 'as=admin')).text(); ok('reports: 14-point revenue chart, KPIs, category donut, top sellers', (rep.match(/class="dot"/g) || []).length === 14 && /Units sold/.test(rep) && /class="seg c0"/.test(rep) && /Maison — Piece/.test(rep));
    const nf = await (await get('/?tab=new', 'as=admin')).text(); ok('add-product form has name, price, description, photo upload', /name="name"/.test(nf) && /name="price_inr"/.test(nf) && /name="description"/.test(nf) && /id="f-files"/.test(nf));
    const ef = await (await get('/?tab=edit&id=5', 'as=admin')).text(); ok('edit form is pre-filled incl. photos', /value="Rose Dress"/.test(ef) && /Soft crepe/.test(ef) && /data-url="\/media\/u\/7"/.test(ef));
    const pr = await get('/?tab=products&q=zz', 'as=admin'); await pr.text(); ok('product search is forwarded to the backend', seen.some((u) => u === '/api/admin/products?q=zz'));
    const bad = await get('/?tab=<script>', 'as=admin'); ok('unknown tab falls back to reports', bad.status === 200 && /Revenue/.test(await bad.text()));
    const h = await get('/?tab=orders', 'as=admin'); await h.text();
    ok("CSP script-src 'self' + jsdelivr Vue CDN; noindex", /script-src 'self' https:\/\/cdn\.jsdelivr\.net(;|$)/.test(h.headers.get('content-security-policy') || '') && h.headers.get('x-robots-tag') === 'noindex, nofollow');
    const px = await fetch(`http://localhost:${PORT}/api/admin/products/1`, { method: 'POST', headers: { cookie: 'as=admin', 'content-type': 'application/json' }, body: '{"stock":3}' });
    ok('POST /api/* is proxied to the backend', px.status === 200);
    const prHtml = await (await get('/?tab=products', 'as=admin')).text();
    ok('products table renders Delete button per row', /data-delete-product="1"/.test(prHtml));
    const delPx = await fetch(`http://localhost:${PORT}/api/admin/product/1/delete`, { method: 'POST', headers: { cookie: 'as=admin', 'content-type': 'application/json' }, body: '{"permanent":true}' });
    ok('POST /api/admin/product/:id/delete is proxied', delPx.status === 200);
    ok('dashboard JS served', (await get('/js/dashboard.js')).status === 200);
    ok('unknown Host → 421', (await new Promise((res) => { const q = http.request({ host: 'localhost', port: PORT, path: '/', headers: { host: 'evil.example' } }, (r) => { r.resume(); res(r.statusCode); }); q.end(); })) === 421);
    stub.close(); stub.closeAllConnections && stub.closeAllConnections();
    const down = await get('/', 'as=admin'); ok('backend down → friendly 503 page', down.status === 503 && /unreachable/.test(await down.text()));
  } catch (e) { fail++; console.log('  ✗ crashed:', e.stack); }
  srv.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
