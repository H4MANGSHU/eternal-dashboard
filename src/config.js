'use strict';
require('dotenv').config();
const env = process.env;
const isProd = env.NODE_ENV === 'production';
const port = parseInt(env.PORT, 10) || 3001;
const strip = (s) => (s || '').replace(/\/+$/, '');
const cfg = {
  isProd, port,
  backendUrl: strip(env.BACKEND_URL || 'http://localhost:4000'),
  origin: strip(env.DASHBOARD_ORIGIN || `http://localhost:${port}`),
  storeUrl: strip(env.STORE_URL || ''),
  allowedHosts: (env.ALLOWED_HOSTS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
};
cfg.canonicalHost = new URL(cfg.origin).host.toLowerCase();
cfg.allowedHosts.push(cfg.canonicalHost);
if (!isProd) cfg.allowedHosts.push(`localhost:${port}`, `127.0.0.1:${port}`);
if (isProd && !cfg.origin.startsWith('https://')) { console.error('FATAL: DASHBOARD_ORIGIN must be https in production'); process.exit(1); }
module.exports = cfg;
