'use strict';
require('dotenv').config();
const env = process.env;
const isProd = env.NODE_ENV === 'production';
const port = parseInt(env.PORT, 10) || 3001;
const strip = (s) => (s || '').trim().replace(/\/+$/, '');
const normOrigin = (raw, fallback) => {
  const v = strip(raw) || fallback;
  if (/^https?:\/\//i.test(v)) return v;
  const proto = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(v) ? 'http://' : 'https://';
  return proto + v;
};

const vercelProdHost = env.VERCEL === '1' ? strip(env.VERCEL_PROJECT_PRODUCTION_URL || env.VERCEL_URL) : '';
const vercelOrigin = vercelProdHost ? `https://${vercelProdHost}` : '';
const defaultOrigin = env.VERCEL === '1' && vercelOrigin ? vercelOrigin : `http://localhost:${port}`;
const rawOrigin = env.DASHBOARD_ORIGIN && !(env.VERCEL === '1' && /^http:\/\/localhost\b/i.test(env.DASHBOARD_ORIGIN))
  ? env.DASHBOARD_ORIGIN
  : defaultOrigin;

const isVercel = env.VERCEL === '1';
const rawBackend = env.BACKEND_URL && !(isVercel && /^http:\/\/localhost\b/i.test(env.BACKEND_URL))
  ? env.BACKEND_URL
  : (isVercel ? 'https://eternal-backend-henna.vercel.app' : 'http://localhost:4000');
const rawStore = env.STORE_URL && !(isVercel && /^http:\/\/localhost\b/i.test(env.STORE_URL))
  ? env.STORE_URL
  : '';

const cfg = {
  isProd, port,
  backendUrl: normOrigin(rawBackend, 'https://eternal-backend-henna.vercel.app'),
  origin: normOrigin(rawOrigin, defaultOrigin),
  storeUrl: rawStore ? normOrigin(rawStore, '') : '',
  allowedHosts: (env.ALLOWED_HOSTS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
};
cfg.canonicalHost = new URL(cfg.origin).host.toLowerCase();
cfg.allowedHosts.push(cfg.canonicalHost);
if (env.VERCEL_URL) cfg.allowedHosts.push(strip(env.VERCEL_URL).toLowerCase());
if (env.VERCEL_BRANCH_URL) cfg.allowedHosts.push(strip(env.VERCEL_BRANCH_URL).toLowerCase());
if (env.VERCEL_PROJECT_PRODUCTION_URL) cfg.allowedHosts.push(strip(env.VERCEL_PROJECT_PRODUCTION_URL).toLowerCase());
if (!isProd) cfg.allowedHosts.push(`localhost:${port}`, `127.0.0.1:${port}`);
if (isProd && !cfg.origin.startsWith('https://')) {
  console.error('FATAL: DASHBOARD_ORIGIN must be https in production');
  if (env.VERCEL !== '1') process.exit(1);
}
module.exports = cfg;
