// Sets assets/x-banner.png as my X (Twitter) header, when it changed since the
// last upload and at most once every MIN_HOURS, so the pay-per-use X API costs
// a few cents a month. What was uploaded last is kept in data/x-banner.json.
//
// Needs the four OAuth 1.0a keys of an X app with read and write access:
// X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_TOKEN_SECRET.
// Without them it does nothing. --force (or X_BANNER_FORCE=1) skips both checks.

import { createHash, createHmac, randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PNG = join(ROOT, 'assets', 'x-banner.png');
const STATE = join(ROOT, 'data', 'x-banner.json');
const MIN_HOURS = 20;
const API = 'https://api.x.com';

// RFC 3986 percent-encoding, as OAuth 1.0a wants it.
export const enc = (s) => encodeURIComponent(String(s)).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

// The HMAC-SHA1 signature of a request. `params` are the query and form
// parameters plus the oauth_* ones; a JSON body is not signed.
export function signature(method, url, params, consumerSecret, tokenSecret) {
  const pairs = Object.entries(params)
    .map(([k, v]) => [enc(k), enc(v)])
    .sort(([a, av], [b, bv]) => (a === b ? (av < bv ? -1 : 1) : a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const base = [method.toUpperCase(), enc(url), enc(pairs)].join('&');
  return createHmac('sha1', `${enc(consumerSecret)}&${enc(tokenSecret)}`).update(base).digest('base64');
}

function authHeader(method, url, keys, signed = {}) {
  const oauth = {
    oauth_consumer_key: keys.apiKey,
    oauth_nonce: randomBytes(16).toString('hex'),
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: String(Math.floor(Date.now() / 1000)),
    oauth_token: keys.accessToken,
    oauth_version: '1.0',
  };
  oauth.oauth_signature = signature(method, url, { ...signed, ...oauth }, keys.apiSecret, keys.accessSecret);
  return `OAuth ${Object.entries(oauth).map(([k, v]) => `${enc(k)}="${enc(v)}"`).join(', ')}`;
}

async function call(method, path, keys, { json, form } = {}) {
  const url = `${API}${path}`;
  const headers = { Authorization: authHeader(method, url, keys, form || {}) };
  let body;
  if (json) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  } else if (form) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = Object.entries(form).map(([k, v]) => `${enc(k)}=${enc(v)}`).join('&');
  }
  const res = await fetch(url, { method, headers, body });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`${method} ${path} failed: ${res.status} ${text.slice(0, 400)}`);
    err.status = res.status;
    throw err;
  }
  return text ? JSON.parse(text) : {};
}

// Upload the image, then make it the header. The v2 endpoint is new (Nov 2026);
// if X does not know it, fall back to the long-standing v1.1 one.
async function setBanner(png, keys) {
  const media = png.toString('base64');
  const up = await call('POST', '/2/media/upload', keys, { json: { media, media_category: 'tweet_image' } });
  const mediaId = up.data?.id;
  if (!mediaId) throw new Error(`Upload returned no media id: ${JSON.stringify(up).slice(0, 300)}`);
  try {
    await call('PUT', '/2/users/me/profile_banner', keys, { json: { media_id: mediaId } });
    return 'v2';
  } catch (err) {
    if (err.status !== 404 && err.status !== 405) throw err;
    console.log(`v2 banner endpoint not available (${err.status}), trying v1.1.`);
    await call('POST', '/1.1/account/update_profile_banner.json', keys, { form: { banner: media } });
    return 'v1.1';
  }
}

async function main() {
  const env = process.env;
  const keys = {
    apiKey: env.X_API_KEY,
    apiSecret: env.X_API_SECRET,
    accessToken: env.X_ACCESS_TOKEN,
    accessSecret: env.X_ACCESS_TOKEN_SECRET,
  };
  if (!Object.values(keys).every(Boolean)) {
    console.log('No X keys set, so the X header is left as it is.');
    return;
  }
  const force = process.argv.includes('--force') || env.X_BANNER_FORCE === '1';
  const png = await readFile(PNG);
  const sha = createHash('sha256').update(png).digest('hex');
  const state = JSON.parse(await readFile(STATE, 'utf8').catch(() => '{}'));

  if (!force && state.sha === sha) {
    console.log('X header is already this image.');
    return;
  }
  const hoursAgo = state.uploadedAt ? (Date.now() - Date.parse(state.uploadedAt)) / 36e5 : Infinity;
  if (!force && hoursAgo < MIN_HOURS) {
    console.log(`X header was updated ${hoursAgo.toFixed(1)} h ago; the next update waits until ${MIN_HOURS} h.`);
    return;
  }

  const via = await setBanner(png, keys);
  await writeFile(STATE, `${JSON.stringify({ sha, uploadedAt: new Date().toISOString(), via }, null, 2)}\n`);
  console.log(`X header updated (${via}).`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
