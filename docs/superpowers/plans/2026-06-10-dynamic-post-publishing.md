# Dynamic Post Publishing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the manual "generate HTML → download → upload → manually edit setups.html" workflow with a system where `post-generator.html` publishes structured post data to a Google Sheet via a Vercel serverless API, and `setups.html` / a new `post.html` render posts dynamically from that Sheet.

**Architecture:** Zero-dependency Vercel serverless functions (`api/posts.js` + `api/_lib/*`) read/write a 3-tab Google Sheet (`Posts`, `Setups`, `ClosedTrades`) via a Google service-account JWT (built with `node:crypto`, no external packages). `post-generator.html` builds a JSON payload from its existing form fields and calls `POST`/`PUT`/`DELETE /api/posts`. `setups.html` and the new `post.html` call `GET /api/posts` / `GET /api/posts?id=X` to render dynamic posts alongside the 3 existing static posts. The purple/gold theme in `styles.css` is untouched.

**Tech Stack:** Plain HTML/CSS/JS (no framework), Vercel serverless functions (Node runtime, ES modules), Google Sheets API v4 via service-account JWT, Node's built-in test runner (`node --test`, zero npm dependencies).

---

## Task 1: Project scaffolding (`package.json`)

**Files:**
- Create: `/Users/cristobal/projects/WheelCommunitySite/package.json`

- [ ] **Step 1: Create `package.json`**

```json
{
  "name": "percentwins",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --test"
  }
}
```

- [ ] **Step 2: Run the test command to confirm it executes cleanly with no test files yet**

Run: `cd /Users/cristobal/projects/WheelCommunitySite && npm test`
Expected: exits with code 0 (no test files found yet — this just confirms `node --test` runs under this config).

- [ ] **Step 3: Commit**

```bash
git add package.json
git commit -m "chore: add package.json for serverless API and tests"
```

---

## Task 2: Google service-account auth helper (`api/_lib/googleAuth.js`)

**Files:**
- Create: `api/_lib/googleAuth.js`
- Test: `test/googleAuth.test.js`

- [ ] **Step 1: Write the failing test**

Create `test/googleAuth.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { buildJwt, getAccessToken } from '../api/_lib/googleAuth.js';

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  publicKeyEncoding: { type: 'pkcs1', format: 'pem' }
});

function decodeSegment(segment) {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
}

test('buildJwt produces a header.claims.signature JWT with the right claims', () => {
  const now = 1700000000;
  const jwt = buildJwt('sa@example.com', privateKey, 'https://www.googleapis.com/auth/spreadsheets', now);
  const [headerSeg, claimsSeg, sigSeg] = jwt.split('.');

  assert.deepEqual(decodeSegment(headerSeg), { alg: 'RS256', typ: 'JWT' });

  const claims = decodeSegment(claimsSeg);
  assert.equal(claims.iss, 'sa@example.com');
  assert.equal(claims.scope, 'https://www.googleapis.com/auth/spreadsheets');
  assert.equal(claims.aud, 'https://oauth2.googleapis.com/token');
  assert.equal(claims.iat, now);
  assert.equal(claims.exp, now + 3600);

  const signingInput = `${headerSeg}.${claimsSeg}`;
  const signature = Buffer.from(sigSeg.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  const verified = crypto.verify('RSA-SHA256', Buffer.from(signingInput), publicKey, signature);
  assert.equal(verified, true);
});

test('getAccessToken exchanges the JWT for an access token', async () => {
  let capturedBody;
  const fetchImpl = async (url, opts) => {
    assert.equal(url, 'https://oauth2.googleapis.com/token');
    capturedBody = new URLSearchParams(opts.body);
    return { ok: true, json: async () => ({ access_token: 'fake-token' }) };
  };
  const token = await getAccessToken('sa@example.com', privateKey, fetchImpl);
  assert.equal(token, 'fake-token');
  assert.equal(capturedBody.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
  assert.ok(capturedBody.get('assertion'));
});

test('getAccessToken throws on a non-ok response', async () => {
  const fetchImpl = async () => ({ ok: false, status: 401 });
  await assert.rejects(() => getAccessToken('sa@example.com', privateKey, fetchImpl));
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd /Users/cristobal/projects/WheelCommunitySite && node --test test/googleAuth.test.js`
Expected: FAIL — `Cannot find module '../api/_lib/googleAuth.js'`

- [ ] **Step 3: Create `api/_lib/googleAuth.js`**

```js
import crypto from 'node:crypto';

function base64url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function buildJwt(serviceAccountEmail, privateKey, scope, now = Math.floor(Date.now() / 1000)) {
  const header = { alg: 'RS256', typ: 'JWT' };
  const claims = {
    iss: serviceAccountEmail,
    scope,
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now
  };
  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  const signature = crypto
    .sign('RSA-SHA256', Buffer.from(signingInput), privateKey)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `${signingInput}.${signature}`;
}

export async function getAccessToken(serviceAccountEmail, privateKey, fetchImpl = fetch) {
  const jwt = buildJwt(serviceAccountEmail, privateKey, 'https://www.googleapis.com/auth/spreadsheets');
  const res = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt
    })
  });
  if (!res.ok) {
    throw new Error(`Token exchange failed: ${res.status}`);
  }
  const data = await res.json();
  return data.access_token;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd /Users/cristobal/projects/WheelCommunitySite && node --test test/googleAuth.test.js`
Expected: PASS — 3 tests passing

- [ ] **Step 5: Commit**

```bash
git add api/_lib/googleAuth.js test/googleAuth.test.js
git commit -m "feat: add Google service-account JWT auth helper"
```

---

## Task 3: Sheets read/write helpers (`api/_lib/sheets.js`)

**Files:**
- Create: `api/_lib/sheets.js`
- Test: `test/sheets.test.js`

- [ ] **Step 1: Write the failing test**

Create `test/sheets.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { getValues, updateValues, appendRows, clearValues } from '../api/_lib/sheets.js';

const { privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  publicKeyEncoding: { type: 'pkcs1', format: 'pem' }
});

const env = {
  GOOGLE_SERVICE_ACCOUNT_EMAIL: 'test@example.com',
  GOOGLE_PRIVATE_KEY: privateKey,
  SHEET_ID: 'sheet123'
};

function withTokenFetch(handler) {
  return async (url, opts) => {
    if (url.includes('oauth2.googleapis.com/token')) {
      return { ok: true, json: async () => ({ access_token: 'fake-token' }) };
    }
    return handler(url, opts);
  };
}

test('getValues returns rows from the sheet', async () => {
  const fetchImpl = withTokenFetch(async (url) => {
    assert.match(url, /spreadsheets\/sheet123\/values\/Posts!A%3AH/);
    return { ok: true, json: async () => ({ values: [['id1', 'monday']] }) };
  });
  const rows = await getValues(env, 'Posts!A:H', fetchImpl);
  assert.deepEqual(rows, [['id1', 'monday']]);
});

test('getValues returns an empty array when the range has no values', async () => {
  const fetchImpl = withTokenFetch(async () => ({ ok: true, json: async () => ({}) }));
  const rows = await getValues(env, 'Posts!A:H', fetchImpl);
  assert.deepEqual(rows, []);
});

test('getValues throws on non-ok response', async () => {
  const fetchImpl = withTokenFetch(async () => ({ ok: false, status: 500 }));
  await assert.rejects(() => getValues(env, 'Posts!A:H', fetchImpl));
});

test('appendRows posts multiple rows to the append endpoint', async () => {
  let body;
  const fetchImpl = withTokenFetch(async (url, opts) => {
    assert.match(url, /:append\?valueInputOption=USER_ENTERED/);
    body = JSON.parse(opts.body);
    return { ok: true, json: async () => ({}) };
  });
  await appendRows(env, 'Setups!A:R', [['a', '1'], ['b', '2']], fetchImpl);
  assert.deepEqual(body, { values: [['a', '1'], ['b', '2']] });
});

test('updateValues PUTs the values to the range', async () => {
  let method, url2;
  const fetchImpl = withTokenFetch(async (url, opts) => {
    method = opts.method;
    url2 = url;
    return { ok: true, json: async () => ({}) };
  });
  await updateValues(env, 'Setups!A2:R3', [['a', '1'], ['b', '2']], fetchImpl);
  assert.equal(method, 'PUT');
  assert.match(url2, /valueInputOption=USER_ENTERED/);
});

test('clearValues POSTs to the clear endpoint', async () => {
  let url2, method;
  const fetchImpl = withTokenFetch(async (url, opts) => {
    url2 = url;
    method = opts.method;
    return { ok: true, json: async () => ({}) };
  });
  await clearValues(env, 'Setups!A4:R10', fetchImpl);
  assert.match(url2, /Setups!A4%3AR10:clear/);
  assert.equal(method, 'POST');
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd /Users/cristobal/projects/WheelCommunitySite && node --test test/sheets.test.js`
Expected: FAIL — `Cannot find module '../api/_lib/sheets.js'`

- [ ] **Step 3: Create `api/_lib/sheets.js`**

```js
import { getAccessToken } from './googleAuth.js';

const BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

async function authHeaders(env, fetchImpl) {
  const token = await getAccessToken(env.GOOGLE_SERVICE_ACCOUNT_EMAIL, env.GOOGLE_PRIVATE_KEY, fetchImpl);
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

export async function getValues(env, range, fetchImpl = fetch) {
  const headers = await authHeaders(env, fetchImpl);
  const res = await fetchImpl(`${BASE}/${env.SHEET_ID}/values/${encodeURIComponent(range)}`, { headers });
  if (!res.ok) throw new Error(`getValues failed: ${res.status}`);
  const data = await res.json();
  return data.values || [];
}

export async function updateValues(env, range, values, fetchImpl = fetch) {
  const headers = await authHeaders(env, fetchImpl);
  const url = `${BASE}/${env.SHEET_ID}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`;
  const res = await fetchImpl(url, { method: 'PUT', headers, body: JSON.stringify({ values }) });
  if (!res.ok) throw new Error(`updateValues failed: ${res.status}`);
  return res.json();
}

export async function appendRows(env, range, rows, fetchImpl = fetch) {
  const headers = await authHeaders(env, fetchImpl);
  const url = `${BASE}/${env.SHEET_ID}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED`;
  const res = await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify({ values: rows }) });
  if (!res.ok) throw new Error(`appendRows failed: ${res.status}`);
  return res.json();
}

export async function clearValues(env, range, fetchImpl = fetch) {
  const headers = await authHeaders(env, fetchImpl);
  const url = `${BASE}/${env.SHEET_ID}/values/${encodeURIComponent(range)}:clear`;
  const res = await fetchImpl(url, { method: 'POST', headers, body: '{}' });
  if (!res.ok) throw new Error(`clearValues failed: ${res.status}`);
  return res.json();
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd /Users/cristobal/projects/WheelCommunitySite && node --test test/sheets.test.js`
Expected: PASS — 6 tests passing

- [ ] **Step 5: Commit**

```bash
git add api/_lib/sheets.js test/sheets.test.js
git commit -m "feat: add Google Sheets read/write helper functions"
```

---

## Task 4: Publish key check (`api/_lib/auth.js`)

**Files:**
- Create: `api/_lib/auth.js`
- Test: `test/auth.test.js`

- [ ] **Step 1: Write the failing test**

Create `test/auth.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPublishKey } from '../api/_lib/auth.js';

test('checkPublishKey returns true when header matches PUBLISH_KEY', () => {
  process.env.PUBLISH_KEY = 'secret123';
  assert.equal(checkPublishKey({ headers: { 'x-publish-key': 'secret123' } }), true);
  delete process.env.PUBLISH_KEY;
});

test('checkPublishKey returns false when header is missing', () => {
  process.env.PUBLISH_KEY = 'secret123';
  assert.equal(checkPublishKey({ headers: {} }), false);
  delete process.env.PUBLISH_KEY;
});

test('checkPublishKey returns false when PUBLISH_KEY env var is unset', () => {
  delete process.env.PUBLISH_KEY;
  assert.equal(checkPublishKey({ headers: { 'x-publish-key': 'anything' } }), false);
});

test('checkPublishKey returns false when header does not match', () => {
  process.env.PUBLISH_KEY = 'secret123';
  assert.equal(checkPublishKey({ headers: { 'x-publish-key': 'wrong' } }), false);
  delete process.env.PUBLISH_KEY;
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd /Users/cristobal/projects/WheelCommunitySite && node --test test/auth.test.js`
Expected: FAIL — `Cannot find module '../api/_lib/auth.js'`

- [ ] **Step 3: Create `api/_lib/auth.js`**

```js
export function checkPublishKey(req) {
  const key = req.headers['x-publish-key'];
  return Boolean(key) && Boolean(process.env.PUBLISH_KEY) && key === process.env.PUBLISH_KEY;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd /Users/cristobal/projects/WheelCommunitySite && node --test test/auth.test.js`
Expected: PASS — 4 tests passing

- [ ] **Step 5: Commit**

```bash
git add api/_lib/auth.js test/auth.test.js
git commit -m "feat: add publish-key auth check"
```

---

## Task 5: Post/row helper functions (`api/_lib/posts.js`)

**Files:**
- Create: `api/_lib/posts.js`
- Test: `test/posts.test.js`

- [ ] **Step 1: Write the failing test**

Create `test/posts.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  POST_ID_SUFFIX, makePostId, makeExcerpt, colLetter,
  POSTS_COLUMNS, SETUPS_COLUMNS, CLOSED_TRADES_COLUMNS,
  postToRow, rowToPost, setupToRow, rowToSetup, closedTradeToRow, rowToClosedTrade
} from '../api/_lib/posts.js';

test('makePostId builds id from date and type using POST_ID_SUFFIX', () => {
  assert.equal(makePostId('2026-06-15', 'monday'), '2026-06-15-monday-watchlist');
  assert.equal(makePostId('2026-06-16', 'tuesday'), '2026-06-16-tuesday-setups');
  assert.equal(makePostId('2026-06-19', 'friday'), '2026-06-19-friday-update');
  assert.equal(POST_ID_SUFFIX.monday, 'monday-watchlist');
});

test('makeExcerpt prefers marketContext when non-empty', () => {
  assert.equal(makeExcerpt('VIX is calm this week.', 'My plan is to wait.'), 'VIX is calm this week.');
});

test('makeExcerpt falls back to closingNote when marketContext is empty or whitespace', () => {
  assert.equal(makeExcerpt('', 'My plan is to wait.'), 'My plan is to wait.');
  assert.equal(makeExcerpt('   ', 'My plan is to wait.'), 'My plan is to wait.');
});

test('makeExcerpt truncates to 120 characters', () => {
  const long = 'x'.repeat(150);
  const excerpt = makeExcerpt(long, '');
  assert.equal(excerpt.length, 120);
  assert.equal(excerpt, 'x'.repeat(120));
});

test('makeExcerpt does not truncate strings under 120 characters', () => {
  const short = 'Short market note.';
  assert.equal(makeExcerpt(short, ''), short);
});

test('colLetter converts column index to spreadsheet letter', () => {
  assert.equal(colLetter(1), 'A');
  assert.equal(colLetter(8), 'H');
  assert.equal(colLetter(11), 'K');
  assert.equal(colLetter(18), 'R');
  assert.equal(colLetter(26), 'Z');
});

test('POSTS_COLUMNS has 8 columns matching the Posts tab schema', () => {
  assert.equal(POSTS_COLUMNS.length, 8);
  assert.equal(colLetter(POSTS_COLUMNS.length), 'H');
});

test('SETUPS_COLUMNS has 18 columns matching the Setups tab schema', () => {
  assert.equal(SETUPS_COLUMNS.length, 18);
  assert.equal(colLetter(SETUPS_COLUMNS.length), 'R');
});

test('CLOSED_TRADES_COLUMNS has 11 columns matching the ClosedTrades tab schema', () => {
  assert.equal(CLOSED_TRADES_COLUMNS.length, 11);
  assert.equal(colLetter(CLOSED_TRADES_COLUMNS.length), 'K');
});

test('postToRow / rowToPost round-trip', () => {
  const post = {
    id: '2026-06-15-monday-watchlist',
    type: 'monday',
    date: '2026-06-15',
    headline: '4 Setups Worth Selling',
    marketContext: 'VIX is calm.',
    closingNote: 'Watching for entries.',
    createdAt: '2026-06-15T12:00:00.000Z',
    updatedAt: '2026-06-15T12:00:00.000Z'
  };
  const row = postToRow(post);
  assert.equal(row.length, 8);
  assert.deepEqual(rowToPost(row), post);
});

test('postToRow fills missing fields with empty string', () => {
  const row = postToRow({ id: 'x', type: 'monday' });
  assert.deepEqual(row, ['x', 'monday', '', '', '', '', '', '']);
});

test('setupToRow / rowToSetup round-trip with isPick true', () => {
  const setup = {
    id: '2026-06-15-monday-watchlist-setup-1',
    postId: '2026-06-15-monday-watchlist',
    postDate: '2026-06-15',
    kind: 'watchlist',
    ticker: 'AAPL',
    price: '195.20',
    optionType: '',
    strike: '190',
    strike2: '',
    expiration: 'Jun 19',
    contracts: '',
    premium: '1.25',
    premiumPct: '0.66%',
    ivRank: '42',
    currentValue: '',
    action: '',
    isPick: true,
    note: 'Strong support at 190.'
  };
  const row = setupToRow(setup);
  assert.equal(row.length, 18);
  assert.equal(row[16], 'TRUE');
  assert.deepEqual(rowToSetup(row), setup);
});

test('setupToRow / rowToSetup round-trip with isPick false', () => {
  const setup = {
    id: '2026-06-15-monday-watchlist-setup-2',
    postId: '2026-06-15-monday-watchlist',
    postDate: '2026-06-15',
    kind: 'entered',
    ticker: 'MSFT',
    price: '',
    optionType: 'CSP',
    strike: '400',
    strike2: '',
    expiration: 'Jun 19',
    contracts: '1',
    premium: '2.10',
    premiumPct: '0.52%',
    ivRank: '',
    currentValue: '',
    action: '',
    isPick: false,
    note: ''
  };
  const row = setupToRow(setup);
  assert.equal(row[16], 'FALSE');
  assert.deepEqual(rowToSetup(row), setup);
});

test('closedTradeToRow / rowToClosedTrade round-trip', () => {
  const trade = {
    id: '2026-06-19-friday-update-closed-1',
    postId: '2026-06-19-friday-update',
    postDate: '2026-06-19',
    ticker: 'AMD',
    optionType: 'CSP',
    contracts: '1',
    strike: '180',
    premiumCollected: '1.85',
    closedPrice: '0.20',
    pnl: '165.00',
    outcome: 'win'
  };
  const row = closedTradeToRow(trade);
  assert.equal(row.length, 11);
  assert.deepEqual(rowToClosedTrade(row), trade);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd /Users/cristobal/projects/WheelCommunitySite && node --test test/posts.test.js`
Expected: FAIL — `Cannot find module '../api/_lib/posts.js'`

- [ ] **Step 3: Create `api/_lib/posts.js`**

```js
export const POST_ID_SUFFIX = {
  monday: 'monday-watchlist',
  tuesday: 'tuesday-setups',
  friday: 'friday-update'
};

export function makePostId(date, type) {
  return `${date}-${POST_ID_SUFFIX[type]}`;
}

export function makeExcerpt(marketContext, closingNote) {
  const source = marketContext && marketContext.trim() ? marketContext : (closingNote || '');
  const trimmed = source.trim();
  return trimmed.length > 120 ? trimmed.slice(0, 120) : trimmed;
}

export function colLetter(n) {
  let letters = '';
  let num = n;
  while (num > 0) {
    const remainder = (num - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    num = Math.floor((num - 1) / 26);
  }
  return letters;
}

export const POSTS_COLUMNS = ['id', 'type', 'date', 'headline', 'marketContext', 'closingNote', 'createdAt', 'updatedAt'];

export const SETUPS_COLUMNS = [
  'id', 'postId', 'postDate', 'kind', 'ticker', 'price', 'optionType', 'strike', 'strike2',
  'expiration', 'contracts', 'premium', 'premiumPct', 'ivRank', 'currentValue', 'action', 'isPick', 'note'
];

export const CLOSED_TRADES_COLUMNS = [
  'id', 'postId', 'postDate', 'ticker', 'optionType', 'contracts', 'strike',
  'premiumCollected', 'closedPrice', 'pnl', 'outcome'
];

export function postToRow(post) {
  return POSTS_COLUMNS.map(c => post[c] ?? '');
}

export function rowToPost(row) {
  const post = {};
  POSTS_COLUMNS.forEach((c, i) => { post[c] = row[i] ?? ''; });
  return post;
}

export function setupToRow(setup) {
  return SETUPS_COLUMNS.map(c => {
    if (c === 'isPick') return setup.isPick ? 'TRUE' : 'FALSE';
    return setup[c] ?? '';
  });
}

export function rowToSetup(row) {
  const setup = {};
  SETUPS_COLUMNS.forEach((c, i) => {
    setup[c] = c === 'isPick' ? row[i] === 'TRUE' : (row[i] ?? '');
  });
  return setup;
}

export function closedTradeToRow(trade) {
  return CLOSED_TRADES_COLUMNS.map(c => trade[c] ?? '');
}

export function rowToClosedTrade(row) {
  const trade = {};
  CLOSED_TRADES_COLUMNS.forEach((c, i) => { trade[c] = row[i] ?? ''; });
  return trade;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd /Users/cristobal/projects/WheelCommunitySite && node --test test/posts.test.js`
Expected: PASS — 13 tests passing

- [ ] **Step 5: Run the full suite**

Run: `cd /Users/cristobal/projects/WheelCommunitySite && npm test`
Expected: PASS — all tests across `test/googleAuth.test.js`, `test/sheets.test.js`, `test/auth.test.js`, `test/posts.test.js`

- [ ] **Step 6: Commit**

```bash
git add api/_lib/posts.js test/posts.test.js
git commit -m "feat: add post/row conversion helpers and id/excerpt utilities"
```

---

## Task 6: `/api/posts.js` — `GET /api/posts` (list)

**Files:**
- Create: `api/posts.js`

This is the main API handler, built incrementally across Tasks 6-10. It is **not** unit-tested with fetch mocks (matching `SPXSpreadsStrategy`'s `api/journal.js`, which also relies only on its `_lib` helpers being unit-tested). Each task's "manual verification" step calls the exported `handler` directly with a mock `req`/`res`, which works without `vercel dev` or any package install.

- [ ] **Step 1: Create `api/posts.js`**

```js
import { getValues } from './_lib/sheets.js';
import { makeExcerpt, colLetter, POSTS_COLUMNS, rowToPost } from './_lib/posts.js';

export const POSTS_RANGE = `Posts!A:${colLetter(POSTS_COLUMNS.length)}`;
export const CACHE_HEADER = 's-maxage=60, stale-while-revalidate=300';

export function hasGoogleEnv(env) {
  return Boolean(env.GOOGLE_SERVICE_ACCOUNT_EMAIL && env.GOOGLE_PRIVATE_KEY && env.SHEET_ID);
}

async function handleList(req, res, env) {
  res.setHeader('Cache-Control', CACHE_HEADER);

  if (!hasGoogleEnv(env)) {
    res.status(200).json({ posts: [] });
    return;
  }

  const rows = await getValues(env, POSTS_RANGE);
  const posts = rows.slice(1)
    .map(rowToPost)
    .map(p => ({
      id: p.id,
      type: p.type,
      date: p.date,
      headline: p.headline,
      excerpt: makeExcerpt(p.marketContext, p.closingNote)
    }))
    .sort((a, b) => (a.date + a.id < b.date + b.id ? 1 : -1));

  res.status(200).json({ posts });
}

export default async function handler(req, res) {
  const env = process.env;

  try {
    if (req.method === 'GET') {
      return await handleList(req, res, env);
    }

    res.status(405).json({ error: 'method not allowed' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}
```

- [ ] **Step 2: Run the full test suite to confirm nothing is broken**

Run: `cd /Users/cristobal/projects/WheelCommunitySite && npm test`
Expected: PASS — same test count as after Task 5 (this file has no unit tests of its own)

- [ ] **Step 3: Manually verify `GET /api/posts` with no Google env vars**

Run:

```bash
cd /Users/cristobal/projects/WheelCommunitySite && node -e "
import('./api/posts.js').then(async ({ default: handler }) => {
  delete process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  delete process.env.GOOGLE_PRIVATE_KEY;
  delete process.env.SHEET_ID;
  const req = { method: 'GET', query: {}, headers: {} };
  const res = {
    statusCode: null, headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(body) { console.log(this.statusCode, JSON.stringify(this.headers), JSON.stringify(body)); }
  };
  await handler(req, res);
});
"
```

Expected: `200 {"Cache-Control":"s-maxage=60, stale-while-revalidate=300"} {"posts":[]}`

- [ ] **Step 4: Commit**

```bash
git add api/posts.js
git commit -m "feat: add GET /api/posts list endpoint"
```

---

## Task 7: `/api/posts.js` — `GET /api/posts?id=X` (single post)

**Files:**
- Edit: `api/posts.js`

- [ ] **Step 1: Update imports and add the `Setups`/`ClosedTrades` range constants**

Find:
```js
import { getValues } from './_lib/sheets.js';
import { makeExcerpt, colLetter, POSTS_COLUMNS, rowToPost } from './_lib/posts.js';

export const POSTS_RANGE = `Posts!A:${colLetter(POSTS_COLUMNS.length)}`;
export const CACHE_HEADER = 's-maxage=60, stale-while-revalidate=300';
```

Replace with:
```js
import { getValues } from './_lib/sheets.js';
import {
  makeExcerpt, colLetter,
  POSTS_COLUMNS, SETUPS_COLUMNS, CLOSED_TRADES_COLUMNS,
  rowToPost, rowToSetup, rowToClosedTrade
} from './_lib/posts.js';

export const POSTS_RANGE = `Posts!A:${colLetter(POSTS_COLUMNS.length)}`;
export const SETUPS_RANGE = `Setups!A:${colLetter(SETUPS_COLUMNS.length)}`;
export const CLOSED_TRADES_RANGE = `ClosedTrades!A:${colLetter(CLOSED_TRADES_COLUMNS.length)}`;
export const CACHE_HEADER = 's-maxage=60, stale-while-revalidate=300';
```

- [ ] **Step 2: Add `handleGetOne` and route `GET /api/posts?id=X` to it**

Find:
```js
export default async function handler(req, res) {
  const env = process.env;

  try {
    if (req.method === 'GET') {
      return await handleList(req, res, env);
    }

    res.status(405).json({ error: 'method not allowed' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}
```

Replace with:
```js
async function handleGetOne(req, res, env) {
  const id = req.query.id;

  if (!hasGoogleEnv(env)) {
    res.status(404).json({ error: 'not found' });
    return;
  }

  const [postRows, setupRows, closedRows] = await Promise.all([
    getValues(env, POSTS_RANGE),
    getValues(env, SETUPS_RANGE),
    getValues(env, CLOSED_TRADES_RANGE)
  ]);

  const post = postRows.slice(1).map(rowToPost).find(p => p.id === id);
  if (!post) {
    res.status(404).json({ error: 'not found' });
    return;
  }

  const setups = setupRows.slice(1).map(rowToSetup).filter(s => s.postId === id);
  const closedTrades = closedRows.slice(1).map(rowToClosedTrade).filter(c => c.postId === id);

  res.setHeader('Cache-Control', CACHE_HEADER);
  res.status(200).json({ post, setups, closedTrades });
}

export default async function handler(req, res) {
  const env = process.env;

  try {
    if (req.method === 'GET') {
      if (req.query && req.query.id) {
        return await handleGetOne(req, res, env);
      }
      return await handleList(req, res, env);
    }

    res.status(405).json({ error: 'method not allowed' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}
```

- [ ] **Step 3: Run the full test suite**

Run: `cd /Users/cristobal/projects/WheelCommunitySite && npm test`
Expected: PASS — unchanged test count

- [ ] **Step 4: Manually verify `GET /api/posts?id=X` with no Google env vars returns 404**

Run:

```bash
cd /Users/cristobal/projects/WheelCommunitySite && node -e "
import('./api/posts.js').then(async ({ default: handler }) => {
  delete process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  delete process.env.GOOGLE_PRIVATE_KEY;
  delete process.env.SHEET_ID;
  const req = { method: 'GET', query: { id: '2026-06-15-monday-watchlist' }, headers: {} };
  const res = {
    statusCode: null,
    setHeader() {}, status(c) { this.statusCode = c; return this; },
    json(body) { console.log(this.statusCode, JSON.stringify(body)); }
  };
  await handler(req, res);
});
"
```

Expected: `404 {"error":"not found"}`

- [ ] **Step 5: Commit**

```bash
git add api/posts.js
git commit -m "feat: add GET /api/posts?id=X single-post endpoint"
```

---

## Task 8: `/api/posts.js` — `POST /api/posts` (create)

**Files:**
- Edit: `api/posts.js`

- [ ] **Step 1: Update imports for write support**

Find:
```js
import { getValues } from './_lib/sheets.js';
import {
  makeExcerpt, colLetter,
  POSTS_COLUMNS, SETUPS_COLUMNS, CLOSED_TRADES_COLUMNS,
  rowToPost, rowToSetup, rowToClosedTrade
} from './_lib/posts.js';
```

Replace with:
```js
import { getValues, appendRows } from './_lib/sheets.js';
import { checkPublishKey } from './_lib/auth.js';
import {
  makePostId, makeExcerpt, colLetter,
  POSTS_COLUMNS, SETUPS_COLUMNS, CLOSED_TRADES_COLUMNS,
  postToRow, rowToPost, setupToRow, rowToSetup, closedTradeToRow, rowToClosedTrade
} from './_lib/posts.js';
```

- [ ] **Step 2: Add `handleCreate` and route `POST /api/posts` to it, gated by `checkPublishKey` and `hasGoogleEnv`**

Find:
```js
export default async function handler(req, res) {
  const env = process.env;

  try {
    if (req.method === 'GET') {
      if (req.query && req.query.id) {
        return await handleGetOne(req, res, env);
      }
      return await handleList(req, res, env);
    }

    res.status(405).json({ error: 'method not allowed' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}
```

Replace with:
```js
async function handleCreate(req, res, env) {
  const body = req.body;
  const id = makePostId(body.date, body.type);

  const postRows = await getValues(env, POSTS_RANGE);
  const exists = postRows.slice(1).map(rowToPost).some(p => p.id === id);
  if (exists) {
    res.status(409).json({ error: 'post already exists' });
    return;
  }

  const now = new Date().toISOString();
  await appendRows(env, POSTS_RANGE, [postToRow({
    id,
    type: body.type,
    date: body.date,
    headline: body.headline,
    marketContext: body.marketContext,
    closingNote: body.closingNote,
    createdAt: now,
    updatedAt: now
  })]);

  const setups = (body.setups || []).map((s, i) => ({
    ...s,
    id: `${id}-setup-${i + 1}`,
    postId: id,
    postDate: body.date
  }));
  if (setups.length) {
    await appendRows(env, SETUPS_RANGE, setups.map(setupToRow));
  }

  const closedTrades = (body.closedTrades || []).map((c, i) => ({
    ...c,
    id: `${id}-closed-${i + 1}`,
    postId: id,
    postDate: body.date
  }));
  if (closedTrades.length) {
    await appendRows(env, CLOSED_TRADES_RANGE, closedTrades.map(closedTradeToRow));
  }

  res.status(200).json({ id });
}

export default async function handler(req, res) {
  const env = process.env;

  try {
    if (req.method === 'GET') {
      if (req.query && req.query.id) {
        return await handleGetOne(req, res, env);
      }
      return await handleList(req, res, env);
    }

    if (req.method === 'POST') {
      if (!checkPublishKey(req)) {
        res.status(401).json({ error: 'unauthorized' });
        return;
      }
      if (!hasGoogleEnv(env)) {
        res.status(503).json({ error: 'not configured' });
        return;
      }
      return await handleCreate(req, res, env);
    }

    res.status(405).json({ error: 'method not allowed' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}
```

Note: `id`, `postId`, and `postDate` for each `setups`/`closedTrades` item are generated here — `post-generator.html` (Tasks 12-13) does **not** send them.

- [ ] **Step 3: Run the full test suite**

Run: `cd /Users/cristobal/projects/WheelCommunitySite && npm test`
Expected: PASS — unchanged test count

- [ ] **Step 4: Manually verify auth/config gating for `POST /api/posts`**

Run:

```bash
cd /Users/cristobal/projects/WheelCommunitySite && node -e "
import('./api/posts.js').then(async ({ default: handler }) => {
  process.env.PUBLISH_KEY = 'testkey';
  delete process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  delete process.env.GOOGLE_PRIVATE_KEY;
  delete process.env.SHEET_ID;
  const makeRes = () => ({
    statusCode: null,
    setHeader() {}, status(c) { this.statusCode = c; return this; },
    json(body) { console.log(this.statusCode, JSON.stringify(body)); }
  });
  await handler({ method: 'POST', headers: {}, body: {} }, makeRes());
  await handler({ method: 'POST', headers: { 'x-publish-key': 'testkey' }, body: {} }, makeRes());
  delete process.env.PUBLISH_KEY;
});
"
```

Expected:
```
401 {"error":"unauthorized"}
503 {"error":"not configured"}
```

Full create-flow testing (against a real Sheet) happens after Sheet + env setup — see Task 19 / spec "Testing" section.

- [ ] **Step 5: Commit**

```bash
git add api/posts.js
git commit -m "feat: add POST /api/posts create endpoint"
```

---

## Task 9: `/api/posts.js` — `PUT /api/posts` (update)

**Files:**
- Edit: `api/posts.js`

- [ ] **Step 1: Update imports for `updateValues`/`clearValues`**

Find:
```js
import { getValues, appendRows } from './_lib/sheets.js';
```

Replace with:
```js
import { getValues, appendRows, updateValues, clearValues } from './_lib/sheets.js';
```

- [ ] **Step 2: Add `rewriteTab`, `replaceChildRows`, and `handleUpdate`, and route `PUT /api/posts` to it**

Find:
```js
export default async function handler(req, res) {
  const env = process.env;

  try {
    if (req.method === 'GET') {
      if (req.query && req.query.id) {
        return await handleGetOne(req, res, env);
      }
      return await handleList(req, res, env);
    }

    if (req.method === 'POST') {
      if (!checkPublishKey(req)) {
        res.status(401).json({ error: 'unauthorized' });
        return;
      }
      if (!hasGoogleEnv(env)) {
        res.status(503).json({ error: 'not configured' });
        return;
      }
      return await handleCreate(req, res, env);
    }

    res.status(405).json({ error: 'method not allowed' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}
```

Replace with:
```js
async function rewriteTab(env, tabName, columns, previousRowCount, newRows) {
  const lastCol = colLetter(columns.length);
  if (newRows.length > 0) {
    await updateValues(env, `${tabName}!A2:${lastCol}${newRows.length + 1}`, newRows);
  }
  if (newRows.length < previousRowCount) {
    await clearValues(env, `${tabName}!A${newRows.length + 2}:${lastCol}${previousRowCount + 1}`);
  }
}

async function replaceChildRows(env, range, tabName, columns, postId, newItems, rowToObj, toRow, decorate) {
  const rows = await getValues(env, range);
  const dataRows = rows.slice(1);
  const kept = dataRows.map(rowToObj).filter(item => item.postId !== postId);
  const added = newItems.map(decorate);
  const allRows = [...kept, ...added].map(toRow);
  await rewriteTab(env, tabName, columns, dataRows.length, allRows);
}

async function handleUpdate(req, res, env) {
  const body = req.body;
  const id = body.id;

  const postRows = await getValues(env, POSTS_RANGE);
  const dataRows = postRows.slice(1);
  const idx = dataRows.findIndex(r => r[0] === id);
  if (idx === -1) {
    res.status(404).json({ error: 'not found' });
    return;
  }

  const updatedRow = postToRow({
    ...rowToPost(dataRows[idx]),
    type: body.type,
    date: body.date,
    headline: body.headline,
    marketContext: body.marketContext,
    closingNote: body.closingNote,
    updatedAt: new Date().toISOString()
  });
  const sheetRow = idx + 2; // header is row 1, data starts at row 2
  await updateValues(env, `Posts!A${sheetRow}:${colLetter(POSTS_COLUMNS.length)}${sheetRow}`, [updatedRow]);

  await replaceChildRows(
    env, SETUPS_RANGE, 'Setups', SETUPS_COLUMNS, id,
    body.setups || [], rowToSetup, setupToRow,
    (s, i) => ({ ...s, id: `${id}-setup-${i + 1}`, postId: id, postDate: body.date })
  );

  await replaceChildRows(
    env, CLOSED_TRADES_RANGE, 'ClosedTrades', CLOSED_TRADES_COLUMNS, id,
    body.closedTrades || [], rowToClosedTrade, closedTradeToRow,
    (c, i) => ({ ...c, id: `${id}-closed-${i + 1}`, postId: id, postDate: body.date })
  );

  res.status(200).json({ id });
}

export default async function handler(req, res) {
  const env = process.env;

  try {
    if (req.method === 'GET') {
      if (req.query && req.query.id) {
        return await handleGetOne(req, res, env);
      }
      return await handleList(req, res, env);
    }

    if (req.method === 'POST' || req.method === 'PUT') {
      if (!checkPublishKey(req)) {
        res.status(401).json({ error: 'unauthorized' });
        return;
      }
      if (!hasGoogleEnv(env)) {
        res.status(503).json({ error: 'not configured' });
        return;
      }
      if (req.method === 'POST') return await handleCreate(req, res, env);
      return await handleUpdate(req, res, env);
    }

    res.status(405).json({ error: 'method not allowed' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}
```

`replaceChildRows` implements the spec's read-filter-rewrite: read the full tab, drop rows belonging to `id`, append the freshly-decorated `newItems`, and write the combined list back from row 2 — clearing any now-unused trailing rows via `rewriteTab`.

- [ ] **Step 3: Run the full test suite**

Run: `cd /Users/cristobal/projects/WheelCommunitySite && npm test`
Expected: PASS — unchanged test count

- [ ] **Step 4: Manually verify auth/config gating for `PUT /api/posts`**

Run:

```bash
cd /Users/cristobal/projects/WheelCommunitySite && node -e "
import('./api/posts.js').then(async ({ default: handler }) => {
  process.env.PUBLISH_KEY = 'testkey';
  delete process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  delete process.env.GOOGLE_PRIVATE_KEY;
  delete process.env.SHEET_ID;
  const makeRes = () => ({
    statusCode: null,
    setHeader() {}, status(c) { this.statusCode = c; return this; },
    json(body) { console.log(this.statusCode, JSON.stringify(body)); }
  });
  await handler({ method: 'PUT', headers: {}, body: {} }, makeRes());
  await handler({ method: 'PUT', headers: { 'x-publish-key': 'testkey' }, body: {} }, makeRes());
  delete process.env.PUBLISH_KEY;
});
"
```

Expected:
```
401 {"error":"unauthorized"}
503 {"error":"not configured"}
```

- [ ] **Step 5: Commit**

```bash
git add api/posts.js
git commit -m "feat: add PUT /api/posts update endpoint with read-filter-rewrite"
```

---

## Task 10: `/api/posts.js` — `DELETE /api/posts?id=X` (delete)

**Files:**
- Edit: `api/posts.js`

- [ ] **Step 1: Add `handleDelete` and route `DELETE /api/posts` to it**

Find:
```js
export default async function handler(req, res) {
  const env = process.env;

  try {
    if (req.method === 'GET') {
      if (req.query && req.query.id) {
        return await handleGetOne(req, res, env);
      }
      return await handleList(req, res, env);
    }

    if (req.method === 'POST' || req.method === 'PUT') {
      if (!checkPublishKey(req)) {
        res.status(401).json({ error: 'unauthorized' });
        return;
      }
      if (!hasGoogleEnv(env)) {
        res.status(503).json({ error: 'not configured' });
        return;
      }
      if (req.method === 'POST') return await handleCreate(req, res, env);
      return await handleUpdate(req, res, env);
    }

    res.status(405).json({ error: 'method not allowed' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}
```

Replace with:
```js
async function handleDelete(req, res, env) {
  const id = req.query.id;

  const postRows = await getValues(env, POSTS_RANGE);
  const dataRows = postRows.slice(1);
  const idx = dataRows.findIndex(r => r[0] === id);
  if (idx === -1) {
    res.status(404).json({ error: 'not found' });
    return;
  }

  const remaining = dataRows.filter((_, i) => i !== idx).map(rowToPost).map(postToRow);
  await rewriteTab(env, 'Posts', POSTS_COLUMNS, dataRows.length, remaining);

  await replaceChildRows(env, SETUPS_RANGE, 'Setups', SETUPS_COLUMNS, id, [], rowToSetup, setupToRow, x => x);
  await replaceChildRows(env, CLOSED_TRADES_RANGE, 'ClosedTrades', CLOSED_TRADES_COLUMNS, id, [], rowToClosedTrade, closedTradeToRow, x => x);

  res.status(200).json({ ok: true });
}

export default async function handler(req, res) {
  const env = process.env;

  try {
    if (req.method === 'GET') {
      if (req.query && req.query.id) {
        return await handleGetOne(req, res, env);
      }
      return await handleList(req, res, env);
    }

    if (req.method === 'POST' || req.method === 'PUT' || req.method === 'DELETE') {
      if (!checkPublishKey(req)) {
        res.status(401).json({ error: 'unauthorized' });
        return;
      }
      if (!hasGoogleEnv(env)) {
        res.status(503).json({ error: 'not configured' });
        return;
      }
      if (req.method === 'POST') return await handleCreate(req, res, env);
      if (req.method === 'PUT') return await handleUpdate(req, res, env);
      return await handleDelete(req, res, env);
    }

    res.status(405).json({ error: 'method not allowed' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}
```

`DELETE` rewrites all three tabs via read-filter-rewrite (including `Posts` itself), avoiding `deleteDimension`/row-index-shift entirely, per the spec's "Updating/deleting rows" section.

- [ ] **Step 2: Run the full test suite**

Run: `cd /Users/cristobal/projects/WheelCommunitySite && npm test`
Expected: PASS — unchanged test count

- [ ] **Step 3: Manually verify auth/config gating for `DELETE /api/posts`**

Run:

```bash
cd /Users/cristobal/projects/WheelCommunitySite && node -e "
import('./api/posts.js').then(async ({ default: handler }) => {
  process.env.PUBLISH_KEY = 'testkey';
  delete process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  delete process.env.GOOGLE_PRIVATE_KEY;
  delete process.env.SHEET_ID;
  const makeRes = () => ({
    statusCode: null,
    setHeader() {}, status(c) { this.statusCode = c; return this; },
    json(body) { console.log(this.statusCode, JSON.stringify(body)); }
  });
  await handler({ method: 'DELETE', query: { id: 'x' }, headers: {} }, makeRes());
  await handler({ method: 'DELETE', query: { id: 'x' }, headers: { 'x-publish-key': 'testkey' } }, makeRes());
  delete process.env.PUBLISH_KEY;
});
"
```

Expected:
```
401 {"error":"unauthorized"}
503 {"error":"not configured"}
```

- [ ] **Step 4: Commit**

```bash
git add api/posts.js
git commit -m "feat: add DELETE /api/posts endpoint with read-filter-rewrite"
```

---

## Task 11: `post-generator.html` — Settings / Publish Key

**Files:**
- Edit: `post-generator.html`

Adds a "⚙ Settings" button to the topbar that opens a small modal for entering the Publish Key, stored in `localStorage` and sent as `X-Publish-Key` on write requests (Tasks 13/16).

- [ ] **Step 1: Add modal/settings CSS**

Find:
```css
    .topbar-logo { color: #fff; font-size: 1.1rem; font-weight: 700; }
    .topbar-logo span { color: #F0C060; }
    .topbar-note { color: rgba(255,255,255,0.45); font-size: 0.78rem; }
```

Replace with:
```css
    .topbar-logo { color: #fff; font-size: 1.1rem; font-weight: 700; }
    .topbar-logo span { color: #F0C060; }
    .topbar-note { color: rgba(255,255,255,0.45); font-size: 0.78rem; }
    .topbar-right { display: flex; align-items: center; gap: 16px; }
    .btn-settings {
      background: rgba(255,255,255,0.1);
      border: 1px solid rgba(255,255,255,0.2);
      color: #fff;
      padding: 6px 14px;
      border-radius: var(--radius);
      font-size: 0.78rem;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.2s;
    }
    .btn-settings:hover { background: rgba(255,255,255,0.2); }

    /* ── Modal ── */
    .modal-overlay {
      display: none;
      position: fixed; inset: 0;
      background: rgba(26,16,53,0.5);
      align-items: center; justify-content: center;
      z-index: 100;
    }
    .modal-overlay.open { display: flex; }
    .modal {
      background: var(--white);
      border-radius: var(--radius);
      padding: 28px;
      width: 360px;
      max-width: calc(100vw - 32px);
      box-shadow: 0 12px 40px rgba(26,16,53,0.25);
    }
    .modal h2 { font-size: 1.1rem; margin-bottom: 6px; color: var(--purple); }
    .modal .modal-hint { font-size: 0.82rem; color: var(--muted); margin-bottom: 16px; line-height: 1.5; }
    .modal-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 18px; }
    .btn-modal-cancel, .btn-modal-save {
      padding: 9px 18px;
      border-radius: var(--radius);
      font-size: 0.85rem;
      font-weight: 600;
      cursor: pointer;
      border: 1px solid var(--border);
      background: var(--white);
      color: var(--text);
    }
    .btn-modal-save { background: var(--purple); border-color: var(--purple); color: #fff; }
    .modal-saved-note { font-size: 0.8rem; color: var(--green); margin-top: 8px; display: none; }
    .modal-error-note { font-size: 0.8rem; color: var(--red); margin-top: 8px; display: none; }
```

- [ ] **Step 2: Add the Settings button to the topbar and the Settings modal markup**

Find:
```html
<div class="topbar">
  <div class="topbar-logo">Percent<span>Wins</span> <span style="color:rgba(255,255,255,0.3); font-weight:300; margin-left:8px;">Post Generator</span></div>
  <div class="topbar-note">Internal tool — not public</div>
</div>
```

Replace with:
```html
<div class="topbar">
  <div class="topbar-logo">Percent<span>Wins</span> <span style="color:rgba(255,255,255,0.3); font-weight:300; margin-left:8px;">Post Generator</span></div>
  <div class="topbar-right">
    <div class="topbar-note">Internal tool — not public</div>
    <button class="btn-settings" onclick="openSettings()">⚙ Settings</button>
  </div>
</div>

<div class="modal-overlay" id="settings-modal">
  <div class="modal">
    <h2>Settings</h2>
    <p class="modal-hint">Your Publish Key is stored only in this browser (localStorage) and sent as the <code>X-Publish-Key</code> header when you publish, update, or delete a post.</p>
    <div class="form-group">
      <label>Publish Key</label>
      <input type="password" id="settings-publish-key" placeholder="Paste your Publish Key"/>
    </div>
    <div class="modal-saved-note" id="settings-saved-note">✓ Saved</div>
    <div class="modal-actions">
      <button class="btn-modal-cancel" onclick="closeSettings()">Close</button>
      <button class="btn-modal-save" onclick="savePublishKey()">Save</button>
    </div>
  </div>
</div>
```

- [ ] **Step 3: Add Publish Key storage helpers and modal open/close/save functions**

Find:
```js
  // ── State ──────────────────────────────────────────────
  var currentType = 'monday';
```

Replace with:
```js
  // ── Settings / Publish Key ─────────────────────────────
  var PUBLISH_KEY_STORAGE = 'percentwins-publish-key';

  function getPublishKey() {
    return localStorage.getItem(PUBLISH_KEY_STORAGE) || '';
  }

  function openSettings() {
    document.getElementById('settings-publish-key').value = getPublishKey();
    document.getElementById('settings-saved-note').style.display = 'none';
    document.getElementById('settings-modal').classList.add('open');
  }

  function closeSettings() {
    document.getElementById('settings-modal').classList.remove('open');
  }

  function savePublishKey() {
    var key = document.getElementById('settings-publish-key').value.trim();
    localStorage.setItem(PUBLISH_KEY_STORAGE, key);
    document.getElementById('settings-saved-note').style.display = 'block';
  }

  // ── State ──────────────────────────────────────────────
  var currentType = 'monday';
```

- [ ] **Step 4: Manually verify in a browser**

Run: open `/Users/cristobal/projects/WheelCommunitySite/post-generator.html` directly in a browser (no server needed).

1. Click "⚙ Settings" — modal opens, "Publish Key" field is empty.
2. Type a test value (e.g. `test123`), click "Save" — "✓ Saved" appears.
3. Click "Close", reload the page, click "⚙ Settings" again — the field is pre-filled with `test123`.
4. In the browser console, run `localStorage.getItem('percentwins-publish-key')` — expect `"test123"`.

Expected: all four checks pass. Clean up by clearing the field, clicking Save, and confirming `localStorage.getItem('percentwins-publish-key')` returns `""`.

- [ ] **Step 5: Commit**

```bash
git add post-generator.html
git commit -m "feat: add Settings modal for storing the Publish Key"
```

---

## Task 12: `post-generator.html` — payload builder functions

**Files:**
- Edit: `post-generator.html`

Builds `{type, date, headline, marketContext, closingNote, setups, closedTrades}` from the same form fields `generatePost()` already reads, matching the `Setups`/`ClosedTrades` schemas in `api/_lib/posts.js` (Task 5). `id`/`postId`/`postDate` are generated server-side (Task 8/9) and are **not** included here. `pnl`/`outcome` for closed trades are computed client-side here, mirroring `recalcTotals()`'s math, and sent as-is per the spec.

- [ ] **Step 1: Add the payload builder functions before `getFileName()`**

Find:
```js
  function getFileName() {
```

Replace with:
```js
  // ── Payload Builders (for POST/PUT /api/posts) ─────────
  function buildWatchlistSetups() {
    var rows = document.querySelectorAll('#tickers-container .ticker-row');
    var setups = [];
    rows.forEach(function(row) {
      var ticker = row.querySelector('.t-ticker').value.trim().toUpperCase();
      if (!ticker) return;
      setups.push({
        kind: 'watchlist',
        ticker: ticker,
        price: row.querySelector('.t-price').value.trim(),
        optionType: '',
        strike: row.querySelector('.t-strike').value.trim(),
        strike2: '',
        expiration: row.querySelector('.t-exp').value.trim(),
        contracts: '',
        premium: row.querySelector('.t-prem').value.trim(),
        premiumPct: row.querySelector('.t-pct').value.trim(),
        ivRank: row.querySelector('.t-iv').value.trim(),
        currentValue: '',
        action: '',
        isPick: row.querySelector('.t-pick').checked,
        note: row.querySelector('.t-why').value.trim()
      });
    });
    return setups;
  }

  function buildTuesdaySetups() {
    var rows = document.querySelectorAll('#tuesday-container .ticker-row');
    var setups = [];
    rows.forEach(function(row) {
      var ticker = row.querySelector('.u-ticker').value.trim().toUpperCase();
      if (!ticker) return;
      setups.push({
        kind: 'tuesday-setup',
        ticker: ticker,
        price: row.querySelector('.u-price').value.trim(),
        optionType: '',
        strike: row.querySelector('.u-strike').value.trim(),
        strike2: '',
        expiration: row.querySelector('.u-exp').value.trim(),
        contracts: '',
        premium: '',
        premiumPct: row.querySelector('.u-pct').value.trim(),
        ivRank: row.querySelector('.u-iv').value.trim(),
        currentValue: '',
        action: '',
        isPick: false,
        note: row.querySelector('.u-why').value.trim()
      });
    });
    return setups;
  }

  function buildTradesEnteredSetups(containerId) {
    var rows = document.querySelectorAll('#' + containerId + ' .position-row');
    var setups = [];
    rows.forEach(function(row) {
      var ticker = row.querySelector('.e-ticker').value.trim().toUpperCase();
      if (!ticker) return;
      var strike2El = row.querySelector('.e-strike2');
      var expEl = row.querySelector('.e-exp');
      var premEl = row.querySelector('.e-prem');
      var pctEl = row.querySelector('.e-pct');
      setups.push({
        kind: 'entered',
        ticker: ticker,
        price: '',
        optionType: row.querySelector('.e-type').value,
        strike: row.querySelector('.e-strike').value.trim(),
        strike2: strike2El ? strike2El.value.trim() : '',
        expiration: expEl ? expEl.value.trim() : '',
        contracts: row.querySelector('.e-contracts').value.trim() || '1',
        premium: premEl ? premEl.value.trim() : '',
        premiumPct: pctEl ? pctEl.value.trim() : '',
        ivRank: '',
        currentValue: '',
        action: '',
        isPick: false,
        note: row.querySelector('.e-note').value.trim()
      });
    });
    return setups;
  }

  function buildOpenPositionSetups() {
    var rows = document.querySelectorAll('#positions-container .position-row');
    var setups = [];
    rows.forEach(function(row) {
      var ticker = row.querySelector('.p-ticker').value.trim().toUpperCase();
      if (!ticker) return;
      setups.push({
        kind: 'open-position',
        ticker: ticker,
        price: '',
        optionType: row.querySelector('.p-type').value,
        strike: row.querySelector('.p-strike').value.trim(),
        strike2: '',
        expiration: row.querySelector('.p-exp').value.trim(),
        contracts: '',
        premium: row.querySelector('.p-prem').value.trim(),
        premiumPct: '',
        ivRank: '',
        currentValue: row.querySelector('.p-curr').value.trim(),
        action: row.querySelector('.p-action').value,
        isPick: false,
        note: row.querySelector('.p-note').value.trim()
      });
    });
    return setups;
  }

  function buildClosedTradesPayload() {
    var rows = document.querySelectorAll('#closed-container .position-row');
    var trades = [];
    rows.forEach(function(row) {
      var ticker = row.querySelector('.c-ticker').value.trim().toUpperCase();
      if (!ticker) return;
      var type = row.querySelector('.c-type').value;
      var size = row.querySelector('.c-size').value.trim() || '1';
      var strike = row.querySelector('.c-strike').value.trim();
      var collected = row.querySelector('.c-collected').value.trim();
      var closedAtEl = row.querySelector('.c-closedat');
      var closedAt = closedAtEl ? closedAtEl.value.trim() : '';

      var pnl = '';
      var outcome = '';

      if (type === 'Got Shares') {
        var bought = parseFloat(strike);
        var sold = parseFloat(collected);
        var sizeNum = parseFloat(size);
        if (!isNaN(bought) && !isNaN(sold) && sizeNum > 0) {
          var pnlVal = (sold - bought) * sizeNum;
          pnl = pnlVal.toFixed(2);
          outcome = pnlVal > 0 ? 'win' : (pnlVal < 0 ? 'loss' : '');
        }
      } else {
        var collectedNum = parseFloat(collected);
        var closedAtNum = closedAt !== '' ? parseFloat(closedAt) : NaN;
        var sizeNum2 = parseFloat(size);
        if (!isNaN(collectedNum) && !isNaN(closedAtNum) && sizeNum2 > 0) {
          var pnlVal2 = (collectedNum - closedAtNum) * sizeNum2 * 100;
          pnl = pnlVal2.toFixed(2);
          outcome = pnlVal2 > 0 ? 'win' : (pnlVal2 < 0 ? 'loss' : '');
        }
      }

      trades.push({
        ticker: ticker,
        optionType: type,
        contracts: size,
        strike: strike,
        premiumCollected: collected,
        closedPrice: closedAt,
        pnl: pnl,
        outcome: outcome
      });
    });
    return trades;
  }

  function buildPostPayload() {
    var setups = [];
    var closedTrades = [];

    if (currentType === 'monday') {
      setups = buildWatchlistSetups().concat(buildTradesEnteredSetups('mon-trades-container'));
    } else if (currentType === 'tuesday') {
      setups = buildTuesdaySetups().concat(buildTradesEnteredSetups('tue-trades-container'));
    } else if (currentType === 'friday') {
      setups = buildOpenPositionSetups();
      closedTrades = buildClosedTradesPayload();
    }

    return {
      type: currentType,
      date: document.getElementById('post-date').value,
      headline: document.getElementById('post-headline').value.trim(),
      marketContext: document.getElementById('market-context').value.trim(),
      closingNote: document.getElementById('closing-note').value.trim(),
      setups: setups,
      closedTrades: closedTrades
    };
  }

  function getFileName() {
```

- [ ] **Step 2: Manually verify in a browser**

Run: open `post-generator.html` in a browser.

1. On the Monday tab, click "+ Add Ticker", fill in Ticker `AAPL`, Price `195.20`, Strike `190`, Expiration `Jun 19`, Premium `1.25`, Premium % `0.66%`, IV Rank `42`, check "My Pick", and add a "Why" note.
2. Fill in Headline and Market Context.
3. Open the browser console and run:
   ```js
   JSON.stringify(buildPostPayload(), null, 2)
   ```
4. Confirm the output has `type: "monday"`, the `headline`/`marketContext`/`closingNote` strings, and one `setups` entry with `kind: "watchlist"`, `ticker: "AAPL"`, `price: "195.20"`, `isPick: true`, and the other ticker fields populated.
5. Switch to the Friday tab, add a closed trade with Type `CSP`, Size `1`, Strike `180`, Premium Collected `1.85`, Closed At `0.20`, then re-run `JSON.stringify(buildPostPayload(), null, 2)` and confirm `closedTrades` has one entry with `pnl: "165.00"` and `outcome: "win"`.

Expected: both payloads match the shapes above with no `undefined` values (empty fields are `""`).

- [ ] **Step 3: Commit**

```bash
git add post-generator.html
git commit -m "feat: add payload builder functions for publishing posts"
```

---

## Task 13: `post-generator.html` — Publish/Update button + error handling

**Files:**
- Edit: `post-generator.html`

Adds a "Publish Post" button that `POST`s (or `PUT`s, when editing) to `/api/posts` with the payload from Task 12 and the Publish Key from Task 11, with the exact error copy from the spec's "Error handling" section.

- [ ] **Step 1: Add `.btn-publish` and `.publish-status` CSS**

Find:
```css
    .btn-generate {
      width: 100%;
      padding: 14px;
      background: var(--gold);
      color: #fff;
      border: none;
      border-radius: var(--radius);
      font-family: 'Inter', sans-serif;
      font-size: 0.95rem;
      font-weight: 700;
      cursor: pointer;
      letter-spacing: 0.03em;
      transition: background 0.2s;
      margin-top: 8px;
    }
```

Replace with:
```css
    .btn-generate {
      width: 100%;
      padding: 14px;
      background: var(--gold);
      color: #fff;
      border: none;
      border-radius: var(--radius);
      font-family: 'Inter', sans-serif;
      font-size: 0.95rem;
      font-weight: 700;
      cursor: pointer;
      letter-spacing: 0.03em;
      transition: background 0.2s;
      margin-top: 8px;
    }
    .btn-publish {
      width: 100%;
      padding: 14px;
      background: var(--purple);
      color: #fff;
      border: none;
      border-radius: var(--radius);
      font-family: 'Inter', sans-serif;
      font-size: 0.95rem;
      font-weight: 700;
      cursor: pointer;
      letter-spacing: 0.03em;
      transition: background 0.2s;
      margin-top: 10px;
    }
    .btn-publish:hover { background: var(--purple-mid); }
    .btn-publish:disabled { opacity: 0.6; cursor: not-allowed; }
    .publish-status {
      margin-top: 12px;
      padding: 12px 14px;
      border-radius: var(--radius);
      font-size: 0.85rem;
      line-height: 1.5;
      display: none;
    }
    .publish-status.success { display: block; background: #E6F7F1; color: #1E6B4A; border: 1px solid #b7ead8; }
    .publish-status.error { display: block; background: #FFF0F0; color: #A53B3B; border: 1px solid #F5C0C0; }
    .publish-status a { color: inherit; font-weight: 700; text-decoration: underline; }
```

- [ ] **Step 2: Add the Publish button and status box below "Generate Post HTML"**

Find:
```html
    <button class="btn-generate" onclick="generatePost()">⚡ Generate Post HTML</button>
  </div>
```

Replace with:
```html
    <button class="btn-generate" onclick="generatePost()">⚡ Generate Post HTML</button>

    <button class="btn-publish" id="btn-publish" onclick="publishPost()">📤 Publish Post</button>
    <div class="publish-status" id="publish-status"></div>
  </div>
```

- [ ] **Step 3: Add the `editingPostId` state variable**

Find:
```js
  var closedCount = 0;
  var generatedHTML = '';
```

Replace with:
```js
  var closedCount = 0;
  var generatedHTML = '';
  var editingPostId = null;
```

- [ ] **Step 4: Add `publishPost()` and its status helper**

Find:
```js
  function getFileName() {
```

Replace with:
```js
  // ── Publish / Update ────────────────────────────────────
  function setPublishStatus(type, html) {
    var el = document.getElementById('publish-status');
    el.className = 'publish-status' + (type ? ' ' + type : '');
    el.innerHTML = html;
  }

  async function publishPost() {
    var payload = buildPostPayload();
    var publishKey = getPublishKey();
    var isUpdate = Boolean(editingPostId);

    var btn = document.getElementById('btn-publish');
    btn.disabled = true;
    setPublishStatus('', '');

    try {
      var res = await fetch('/api/posts', {
        method: isUpdate ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Publish-Key': publishKey
        },
        body: JSON.stringify(isUpdate ? Object.assign({ id: editingPostId }, payload) : payload)
      });

      if (res.status === 401) {
        setPublishStatus('error', 'Publish key incorrect or missing — check Settings.');
        return;
      }

      if (res.status === 409) {
        setPublishStatus('error', 'A post for this date/type already exists — edit it from Manage Posts instead.');
        return;
      }

      if (!res.ok) {
        setPublishStatus('error', "Couldn't publish — check your connection and try again.");
        return;
      }

      var data = await res.json();
      var id = data.id || editingPostId;
      setPublishStatus('success', (isUpdate ? 'Post updated.' : 'Post published.') +
        ' <a href="post.html?id=' + encodeURIComponent(id) + '" target="_blank">View post →</a>');
      editingPostId = id;
      btn.textContent = '📤 Update Post';
    } catch (err) {
      setPublishStatus('error', "Couldn't publish — check your connection and try again.");
    } finally {
      btn.disabled = false;
    }
  }

  function getFileName() {
```

- [ ] **Step 5: Manually verify the error/success paths in a browser**

Run: open `post-generator.html` in a browser, fill in a date and headline on the Monday tab, open the console, and run each block below (each overrides `window.fetch` for the next click of "Publish Post" — or call `publishPost()` directly from the console):

```js
// 401
window.fetch = () => Promise.resolve({ ok: false, status: 401, json: async () => ({ error: 'unauthorized' }) });
await publishPost();
document.getElementById('publish-status').textContent
// → "Publish key incorrect or missing — check Settings."

// 409
window.fetch = () => Promise.resolve({ ok: false, status: 409, json: async () => ({ error: 'post already exists' }) });
await publishPost();
document.getElementById('publish-status').textContent
// → "A post for this date/type already exists — edit it from Manage Posts instead."

// network error
window.fetch = () => Promise.reject(new Error('network'));
await publishPost();
document.getElementById('publish-status').textContent
// → "Couldn't publish — check your connection and try again."

// success
window.fetch = () => Promise.resolve({ ok: true, status: 200, json: async () => ({ id: '2026-06-15-monday-watchlist' }) });
await publishPost();
document.getElementById('publish-status').innerHTML
// → 'Post published. <a href="post.html?id=2026-06-15-monday-watchlist" target="_blank">View post →</a>'
document.getElementById('btn-publish').textContent
// → "📤 Update Post"
editingPostId
// → "2026-06-15-monday-watchlist"
```

Expected: each status message and the final button-text/`editingPostId` change match exactly. End-to-end publishing against a real Sheet happens after Sheet + env setup (Task 19).

- [ ] **Step 6: Commit**

```bash
git add post-generator.html
git commit -m "feat: wire Publish/Update button to POST/PUT /api/posts"
```

---

## Task 14: `post-generator.html` — Manage Posts list view

**Files:**
- Edit: `post-generator.html`

Adds a "📋 Manage Posts" button and modal that lists posts from `GET /api/posts` with Edit/Delete buttons. The Edit/Delete button handlers (`editPost`/`deletePost`) are implemented in Tasks 15/16 — this task renders the list and buttons and verifies the list-loading itself.

- [ ] **Step 1: Add Manage Posts modal CSS**

Find:
```css
    .modal-error-note { font-size: 0.8rem; color: var(--red); margin-top: 8px; display: none; }
```

Replace with:
```css
    .modal-error-note { font-size: 0.8rem; color: var(--red); margin-top: 8px; display: none; }
    .modal-wide { width: 560px; }
    .manage-posts-list { max-height: 360px; overflow-y: auto; }
    .manage-post-item {
      display: flex; justify-content: space-between; align-items: center; gap: 12px;
      padding: 12px 0; border-bottom: 1px solid var(--border);
    }
    .manage-post-item:last-child { border-bottom: none; }
    .manage-post-title { font-weight: 600; font-size: 0.9rem; }
    .manage-post-meta { font-size: 0.75rem; color: var(--muted); margin-top: 2px; text-transform: capitalize; }
    .manage-post-actions { display: flex; gap: 8px; flex-shrink: 0; }
    .btn-manage-edit, .btn-manage-delete {
      padding: 6px 14px;
      border-radius: var(--radius);
      font-size: 0.78rem;
      font-weight: 600;
      cursor: pointer;
      border: 1px solid var(--border);
      background: var(--white);
    }
    .btn-manage-edit { color: var(--purple-mid); }
    .btn-manage-delete { color: var(--red); }
    .manage-posts-empty, .manage-posts-error { font-size: 0.85rem; color: var(--muted); padding: 8px 0; }
    .manage-posts-error { color: var(--red); }
```

- [ ] **Step 2: Add the "📋 Manage Posts" button and modal markup**

Find:
```html
  <div class="topbar-right">
    <div class="topbar-note">Internal tool — not public</div>
    <button class="btn-settings" onclick="openSettings()">⚙ Settings</button>
  </div>
</div>
```

Replace with:
```html
  <div class="topbar-right">
    <div class="topbar-note">Internal tool — not public</div>
    <button class="btn-settings" onclick="openManagePosts()">📋 Manage Posts</button>
    <button class="btn-settings" onclick="openSettings()">⚙ Settings</button>
  </div>
</div>

<div class="modal-overlay" id="manage-modal">
  <div class="modal modal-wide">
    <h2>Manage Posts</h2>
    <p class="modal-hint">Published posts from the Sheet. Click Edit to load a post into the form on the left, or Delete to remove it.</p>
    <div class="manage-posts-list" id="manage-posts-list"></div>
    <div class="modal-actions">
      <button class="btn-modal-cancel" onclick="closeManagePosts()">Close</button>
    </div>
  </div>
</div>
```

- [ ] **Step 3: Add `openManagePosts`/`closeManagePosts`/`loadManagePosts`**

Find:
```js
  function savePublishKey() {
    var key = document.getElementById('settings-publish-key').value.trim();
    localStorage.setItem(PUBLISH_KEY_STORAGE, key);
    document.getElementById('settings-saved-note').style.display = 'block';
  }
```

Replace with:
```js
  function savePublishKey() {
    var key = document.getElementById('settings-publish-key').value.trim();
    localStorage.setItem(PUBLISH_KEY_STORAGE, key);
    document.getElementById('settings-saved-note').style.display = 'block';
  }

  // ── Manage Posts ────────────────────────────────────────
  function openManagePosts() {
    document.getElementById('manage-modal').classList.add('open');
    loadManagePosts();
  }

  function closeManagePosts() {
    document.getElementById('manage-modal').classList.remove('open');
  }

  async function loadManagePosts() {
    var list = document.getElementById('manage-posts-list');
    list.innerHTML = '<p class="manage-posts-empty">Loading…</p>';
    try {
      var res = await fetch('/api/posts');
      if (!res.ok) throw new Error('failed to load posts');
      var data = await res.json();

      if (!data.posts || data.posts.length === 0) {
        list.innerHTML = '<p class="manage-posts-empty">No posts yet.</p>';
        return;
      }

      list.innerHTML = '';
      data.posts.forEach(function(post) {
        var item = document.createElement('div');
        item.className = 'manage-post-item';
        item.innerHTML =
          '<div>' +
            '<div class="manage-post-title">' + esc(post.headline || post.id) + '</div>' +
            '<div class="manage-post-meta">' + esc(post.type) + ' — ' + esc(post.date) + '</div>' +
          '</div>' +
          '<div class="manage-post-actions">' +
            '<button class="btn-manage-edit" onclick="editPost(\'' + esc(post.id) + '\')">Edit</button>' +
            '<button class="btn-manage-delete" onclick="deletePost(\'' + esc(post.id) + '\')">Delete</button>' +
          '</div>';
        list.appendChild(item);
      });
    } catch (err) {
      list.innerHTML = '<p class="manage-posts-error">Couldn\'t load posts — check your connection and try again.</p>';
    }
  }
```

- [ ] **Step 4: Manually verify in a browser**

Run: open `post-generator.html` in a browser, open the console, and stub `fetch` before opening the modal:

```js
window.fetch = () => Promise.resolve({
  ok: true,
  json: async () => ({ posts: [
    { id: '2026-06-15-monday-watchlist', type: 'monday', date: '2026-06-15', headline: '4 Setups Worth Selling', excerpt: '...' },
    { id: '2026-06-16-tuesday-setups', type: 'tuesday', date: '2026-06-16', headline: 'Fresh Setups', excerpt: '...' }
  ] })
});
openManagePosts();
document.querySelectorAll('.manage-post-item').length
// → 2
document.querySelector('.manage-post-title').textContent
// → "4 Setups Worth Selling"
document.querySelector('.btn-manage-edit').getAttribute('onclick')
// → "editPost('2026-06-15-monday-watchlist')"
```

Then test the empty and error states:

```js
window.fetch = () => Promise.resolve({ ok: true, json: async () => ({ posts: [] }) });
loadManagePosts();
document.querySelector('.manage-posts-empty').textContent
// → "No posts yet."

window.fetch = () => Promise.reject(new Error('network'));
loadManagePosts();
await new Promise(r => setTimeout(r, 0));
document.querySelector('.manage-posts-error').textContent
// → "Couldn't load posts — check your connection and try again."
```

Expected: all values above match exactly. (Clicking Edit/Delete is verified in Tasks 15/16.)

- [ ] **Step 5: Commit**

```bash
git add post-generator.html
git commit -m "feat: add Manage Posts list view"
```

---

## Task 15: `post-generator.html` — Edit flow

**Files:**
- Edit: `post-generator.html`

Adds `editPost(id)` (called by the Edit button rendered in Task 14) which loads a post via `GET /api/posts?id=X`, switches the form to the matching type tab, clears and repopulates all row containers from `setups`/`closedTrades`, and switches the Publish button to "Update Post" (PUT, handled by Task 13's `publishPost()` via `editingPostId`).

- [ ] **Step 1: Add container/row helpers and per-kind populate functions**

Find:
```js
    } catch (err) {
      list.innerHTML = '<p class="manage-posts-error">Couldn\'t load posts — check your connection and try again.</p>';
    }
  }
```

Replace with:
```js
    } catch (err) {
      list.innerHTML = '<p class="manage-posts-error">Couldn\'t load posts — check your connection and try again.</p>';
    }
  }

  // ── Edit Flow ───────────────────────────────────────────
  function clearContainer(id) {
    document.getElementById(id).innerHTML = '';
  }

  function lastRow(containerId) {
    var rows = document.querySelectorAll('#' + containerId + ' .ticker-row, #' + containerId + ' .position-row');
    return rows[rows.length - 1];
  }

  function populateWatchlistRow(row, setup) {
    row.querySelector('.t-ticker').value = setup.ticker || '';
    row.querySelector('.t-price').value = setup.price || '';
    row.querySelector('.t-strike').value = setup.strike || '';
    row.querySelector('.t-exp').value = setup.expiration || '';
    row.querySelector('.t-prem').value = setup.premium || '';
    row.querySelector('.t-pct').value = setup.premiumPct || '';
    row.querySelector('.t-iv').value = setup.ivRank || '';
    row.querySelector('.t-why').value = setup.note || '';
    row.querySelector('.t-pick').checked = Boolean(setup.isPick);
  }

  function populateTuesdayRow(row, setup) {
    row.querySelector('.u-ticker').value = setup.ticker || '';
    row.querySelector('.u-price').value = setup.price || '';
    row.querySelector('.u-strike').value = setup.strike || '';
    row.querySelector('.u-exp').value = setup.expiration || '';
    row.querySelector('.u-pct').value = setup.premiumPct || '';
    row.querySelector('.u-iv').value = setup.ivRank || '';
    row.querySelector('.u-why').value = setup.note || '';
  }

  function populateTradeRow(row, setup) {
    row.querySelector('.e-ticker').value = setup.ticker || '';
    row.querySelector('.e-type').value = setup.optionType || '';
    row.querySelector('.e-contracts').value = setup.contracts || '';
    row.querySelector('.e-strike').value = setup.strike || '';
    var strike2El = row.querySelector('.e-strike2');
    if (strike2El) strike2El.value = setup.strike2 || '';
    var expEl = row.querySelector('.e-exp');
    if (expEl) expEl.value = setup.expiration || '';
    var premEl = row.querySelector('.e-prem');
    if (premEl) premEl.value = setup.premium || '';
    var pctEl = row.querySelector('.e-pct');
    if (pctEl) pctEl.value = setup.premiumPct || '';
    row.querySelector('.e-note').value = setup.note || '';
  }

  function populatePositionRow(row, setup) {
    row.querySelector('.p-ticker').value = setup.ticker || '';
    row.querySelector('.p-type').value = setup.optionType || '';
    row.querySelector('.p-action').value = setup.action || '';
    row.querySelector('.p-strike').value = setup.strike || '';
    row.querySelector('.p-exp').value = setup.expiration || '';
    row.querySelector('.p-prem').value = setup.premium || '';
    row.querySelector('.p-curr').value = setup.currentValue || '';
    row.querySelector('.p-note').value = setup.note || '';
  }

  function populateClosedRow(row, trade) {
    row.querySelector('.c-ticker').value = trade.ticker || '';
    var typeEl = row.querySelector('.c-type');
    typeEl.value = trade.optionType || '';
    if (typeof updateClosedFields === 'function') {
      updateClosedFields(typeEl, row.id);
    }
    row.querySelector('.c-size').value = trade.contracts || '';
    row.querySelector('.c-strike').value = trade.strike || '';
    row.querySelector('.c-collected').value = trade.premiumCollected || '';
    var closedAtEl = row.querySelector('.c-closedat');
    if (closedAtEl) closedAtEl.value = trade.closedPrice || '';
  }
```

- [ ] **Step 2: Add `editPost(id)`**

Find:
```js
  function populateClosedRow(row, trade) {
    row.querySelector('.c-ticker').value = trade.ticker || '';
    var typeEl = row.querySelector('.c-type');
    typeEl.value = trade.optionType || '';
    if (typeof updateClosedFields === 'function') {
      updateClosedFields(typeEl, row.id);
    }
    row.querySelector('.c-size').value = trade.contracts || '';
    row.querySelector('.c-strike').value = trade.strike || '';
    row.querySelector('.c-collected').value = trade.premiumCollected || '';
    var closedAtEl = row.querySelector('.c-closedat');
    if (closedAtEl) closedAtEl.value = trade.closedPrice || '';
  }
```

Replace with:
```js
  function populateClosedRow(row, trade) {
    row.querySelector('.c-ticker').value = trade.ticker || '';
    var typeEl = row.querySelector('.c-type');
    typeEl.value = trade.optionType || '';
    if (typeof updateClosedFields === 'function') {
      updateClosedFields(typeEl, row.id);
    }
    row.querySelector('.c-size').value = trade.contracts || '';
    row.querySelector('.c-strike').value = trade.strike || '';
    row.querySelector('.c-collected').value = trade.premiumCollected || '';
    var closedAtEl = row.querySelector('.c-closedat');
    if (closedAtEl) closedAtEl.value = trade.closedPrice || '';
  }

  async function editPost(id) {
    try {
      var res = await fetch('/api/posts?id=' + encodeURIComponent(id));
      if (!res.ok) {
        setPublishStatus('error', "Couldn't load post for editing — check your connection and try again.");
        return;
      }
      var data = await res.json();
      var post = data.post;

      var tabBtn = document.querySelector('.type-tab[onclick*="\'' + post.type + '\'"]');
      switchType(post.type, tabBtn);

      document.getElementById('post-date').value = post.date || '';
      document.getElementById('post-headline').value = post.headline || '';
      document.getElementById('market-context').value = post.marketContext || '';
      document.getElementById('closing-note').value = post.closingNote || '';

      tickerCount = 0; positionCount = 0; tuesdayCount = 0;
      monTradeCount = 0; tueTradeCount = 0; closedCount = 0;
      clearContainer('tickers-container');
      clearContainer('mon-trades-container');
      clearContainer('tuesday-container');
      clearContainer('tue-trades-container');
      clearContainer('positions-container');
      clearContainer('closed-container');

      (data.setups || []).forEach(function(setup) {
        if (setup.kind === 'watchlist') {
          addTicker();
          populateWatchlistRow(lastRow('tickers-container'), setup);
        } else if (setup.kind === 'tuesday-setup') {
          addTuesdaySetup();
          populateTuesdayRow(lastRow('tuesday-container'), setup);
        } else if (setup.kind === 'entered') {
          if (post.type === 'tuesday') {
            addTueTrade();
            populateTradeRow(lastRow('tue-trades-container'), setup);
          } else {
            addMonTrade();
            populateTradeRow(lastRow('mon-trades-container'), setup);
          }
        } else if (setup.kind === 'open-position') {
          addPosition();
          populatePositionRow(lastRow('positions-container'), setup);
        }
      });

      (data.closedTrades || []).forEach(function(trade) {
        addClosedTrade();
        populateClosedRow(lastRow('closed-container'), trade);
      });

      if (typeof recalcTotals === 'function') recalcTotals();

      editingPostId = post.id;
      document.getElementById('btn-publish').textContent = '📤 Update Post';
      setPublishStatus('', '');
      closeManagePosts();
      window.scrollTo(0, 0);
    } catch (err) {
      setPublishStatus('error', "Couldn't load post for editing — check your connection and try again.");
    }
  }
```

- [ ] **Step 3: Manually verify in a browser**

Run: open `post-generator.html` in a browser, switch to the Tuesday tab (so we can confirm `editPost` switches it back to Monday), open the console, and run:

```js
window.fetch = () => Promise.resolve({
  ok: true,
  json: async () => ({
    post: {
      id: '2026-06-15-monday-watchlist',
      type: 'monday',
      date: '2026-06-15',
      headline: '4 Setups Worth Selling',
      marketContext: 'Market was choppy into the close.',
      closingNote: 'Watching AAPL and MSFT for entries next week.'
    },
    setups: [
      { kind: 'watchlist', ticker: 'AAPL', price: '210.50', strike: '205', expiration: '2026-06-20', premium: '1.20', premiumPct: '0.6', ivRank: '45', note: 'Strong support at 205', isPick: true },
      { kind: 'entered', ticker: 'MSFT', optionType: 'put', contracts: '2', strike: '420', expiration: '2026-06-20', premium: '3.50', premiumPct: '0.8', note: 'Sold into strength' }
    ],
    closedTrades: [
      { ticker: 'NVDA', optionType: 'put', contracts: '1', strike: '900', premiumCollected: '12.00', closedPrice: '4.00' }
    ]
  })
});
await editPost('2026-06-15-monday-watchlist');

currentType
// → "monday"
document.getElementById('post-headline').value
// → "4 Setups Worth Selling"
document.querySelectorAll('#tickers-container .ticker-row').length
// → 1
document.querySelector('#tickers-container .t-ticker').value
// → "AAPL"
document.querySelector('#tickers-container .t-pick').checked
// → true
document.querySelectorAll('#mon-trades-container .position-row').length
// → 1
document.querySelector('#mon-trades-container .e-ticker').value
// → "MSFT"
document.querySelectorAll('#closed-container .position-row').length
// → 1
document.querySelector('#closed-container .c-ticker').value
// → "NVDA"
editingPostId
// → "2026-06-15-monday-watchlist"
document.getElementById('btn-publish').textContent
// → "📤 Update Post"
```

Then test the error path:

```js
window.fetch = () => Promise.reject(new Error('network'));
await editPost('2026-06-15-monday-watchlist');
document.getElementById('publish-status').textContent
// → "Couldn't load post for editing — check your connection and try again."
```

Expected: all values above match exactly, and the form visibly switches to the Monday tab with the watchlist/trade/closed-trade rows populated.

- [ ] **Step 4: Commit**

```bash
git add post-generator.html
git commit -m "feat: add edit flow to load a post into the form for updating"
```

---

## Task 16: `post-generator.html` — Delete flow

**Files:**
- Edit: `post-generator.html`

Adds `deletePost(id)` (called by the Delete button rendered in Task 14): confirms with the user, calls `DELETE /api/posts?id=X` with the saved Publish Key, and reloads the Manage Posts list on success.

- [ ] **Step 1: Add `deletePost(id)`**

Find:
```js
    } catch (err) {
      setPublishStatus('error', "Couldn't load post for editing — check your connection and try again.");
    }
  }
```

Replace with:
```js
    } catch (err) {
      setPublishStatus('error', "Couldn't load post for editing — check your connection and try again.");
    }
  }

  async function deletePost(id) {
    if (!confirm('Delete this post? This cannot be undone.')) return;

    try {
      var res = await fetch('/api/posts?id=' + encodeURIComponent(id), {
        method: 'DELETE',
        headers: { 'X-Publish-Key': getPublishKey() }
      });

      if (res.status === 401) {
        setPublishStatus('error', 'Publish key incorrect or missing — check Settings.');
        return;
      }

      if (!res.ok) {
        setPublishStatus('error', "Couldn't delete — check your connection and try again.");
        return;
      }

      loadManagePosts();
    } catch (err) {
      setPublishStatus('error', "Couldn't delete — check your connection and try again.");
    }
  }
```

- [ ] **Step 2: Manually verify in a browser**

Run: open `post-generator.html` in a browser, open the console, stub `fetch` so the list loads, then run:

```js
window.fetch = () => Promise.resolve({
  ok: true,
  json: async () => ({ posts: [
    { id: '2026-06-15-monday-watchlist', type: 'monday', date: '2026-06-15', headline: '4 Setups Worth Selling', excerpt: '...' }
  ] })
});
openManagePosts();
document.querySelectorAll('.manage-post-item').length
// → 1

// Decline the confirm dialog — nothing should change
window.confirm = () => false;
await deletePost('2026-06-15-monday-watchlist');
document.querySelectorAll('.manage-post-item').length
// → 1

// Accept, but the delete request fails
window.confirm = () => true;
window.fetch = () => Promise.resolve({ ok: false, status: 500, json: async () => ({ error: 'boom' }) });
await deletePost('2026-06-15-monday-watchlist');
document.getElementById('publish-status').textContent
// → "Couldn't delete — check your connection and try again."

// Accept, delete succeeds, list reloads as empty
window.fetch = () => Promise.resolve({ ok: true, json: async () => ({ posts: [] }) });
await deletePost('2026-06-15-monday-watchlist');
document.querySelector('.manage-posts-empty').textContent
// → "No posts yet."
```

Expected: all values above match exactly.

- [ ] **Step 3: Commit**

```bash
git add post-generator.html
git commit -m "feat: add delete flow for published posts"
```

---

## Task 17: `setups.html` — dynamic posts feed

**Files:**
- Edit: `setups.html`

On load, fetches `GET /api/posts` and prepends a `.post-card` for each dynamic post to `#posts-feed`, above the existing static cards (dynamic posts are always newer than the static ones, so this preserves newest-first order). The existing `filterPosts()` function needs no changes — it already matches on `.post-card` + `data-type`. If the fetch fails, the static cards still render and an inline note appears above the feed.

- [ ] **Step 1: Add `.feed-load-note` CSS**

Find:
```css
    .empty-state {
      text-align: center;
      padding: 60px 20px;
      color: var(--text-muted);
      display: none;
    }
```

Replace with:
```css
    .empty-state {
      text-align: center;
      padding: 60px 20px;
      color: var(--text-muted);
      display: none;
    }
    .feed-load-note {
      text-align: center;
      padding: 12px 20px;
      color: var(--text-muted);
      font-size: 0.85rem;
    }
```

- [ ] **Step 2: Add the dynamic feed loader**

Find:
```js
  <script>
    function filterPosts(type, btn) {
```

Replace with:
```js
  <script>
    var POST_TYPE_LABELS = {
      monday: 'Wheel Watchlist',
      tuesday: 'Fresh Setups',
      friday: 'Position Update'
    };

    function escHtml(str) {
      var div = document.createElement('div');
      div.textContent = str == null ? '' : String(str);
      return div.innerHTML;
    }

    function formatPostDate(dateStr) {
      var parts = dateStr.split('-').map(Number);
      var d = new Date(parts[0], parts[1] - 1, parts[2]);
      var days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
      var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      return {
        day: days[d.getDay()],
        label: months[d.getMonth()] + ' ' + d.getDate() + '<br/>' + d.getFullYear()
      };
    }

    function buildPostCard(post) {
      var dateInfo = formatPostDate(post.date);
      var label = POST_TYPE_LABELS[post.type] || '';
      var a = document.createElement('a');
      a.href = 'post.html?id=' + encodeURIComponent(post.id);
      a.className = 'post-card ' + post.type;
      a.dataset.type = post.type;
      a.innerHTML =
        '<div class="post-meta">' +
          '<div class="post-day">' + dateInfo.day + '</div>' +
          '<div class="post-date">' + dateInfo.label + '</div>' +
        '</div>' +
        '<div class="post-divider"></div>' +
        '<div class="post-body">' +
          '<div class="post-type-badge">' + escHtml(label) + '</div>' +
          '<div class="post-title">' + escHtml(post.headline) + '</div>' +
          '<p class="post-summary">' + escHtml(post.excerpt) + '</p>' +
        '</div>' +
        '<div class="post-arrow">→</div>';
      return a;
    }

    async function loadDynamicPosts() {
      var feed = document.getElementById('posts-feed');
      try {
        var res = await fetch('/api/posts');
        if (!res.ok) throw new Error('failed to load posts');
        var data = await res.json();

        var fragment = document.createDocumentFragment();
        (data.posts || []).forEach(function(post) {
          fragment.appendChild(buildPostCard(post));
        });
        feed.insertBefore(fragment, feed.firstChild);
      } catch (err) {
        var note = document.createElement('p');
        note.className = 'feed-load-note';
        note.textContent = "Couldn't load latest posts — showing recent posts only.";
        feed.parentNode.insertBefore(note, feed);
      }
    }

    loadDynamicPosts();

    function filterPosts(type, btn) {
```

- [ ] **Step 3: Manually verify in a browser**

Run: open `setups.html` in a browser, open the console, and run:

```js
window.fetch = () => Promise.resolve({
  ok: true,
  json: async () => ({ posts: [
    { id: '2026-06-15-monday-watchlist', type: 'monday', date: '2026-06-15', headline: '4 Setups Worth Selling', excerpt: 'Market was choppy into the close.' },
    { id: '2026-06-12-friday-update', type: 'friday', date: '2026-06-12', headline: 'Closing the Week Up 2.1%', excerpt: 'Closed two positions for a win.' }
  ] })
});
await loadDynamicPosts();

document.querySelectorAll('#posts-feed .post-card').length
// → 3 (2 dynamic + 1 existing static)
document.querySelectorAll('#posts-feed .post-card')[0].href
// → ".../post.html?id=2026-06-15-monday-watchlist"
document.querySelectorAll('#posts-feed .post-card')[0].dataset.type
// → "monday"
document.querySelectorAll('#posts-feed .post-card')[1].dataset.type
// → "friday"
document.querySelector('#posts-feed .post-card .post-day').textContent
// → "Mon" (June 15, 2026 is a Monday)
```

Then test the failure path (reload the page first to reset the feed):

```js
window.fetch = () => Promise.reject(new Error('network'));
await loadDynamicPosts();
document.querySelector('.feed-load-note').textContent
// → "Couldn't load latest posts — showing recent posts only."
document.querySelectorAll('#posts-feed .post-card').length
// → 1 (only the static card)
```

Also click each filter button (All / Monday / Tuesday / Friday) and confirm dynamic cards show/hide correctly alongside the static one.

Expected: all values above match exactly, and filtering works for both static and dynamic cards.

- [ ] **Step 4: Commit**

```bash
git add setups.html
git commit -m "feat: load dynamic posts into the setups feed"
```

---

## Task 18: New `post.html` — render a single dynamic post

**Files:**
- Create: `/Users/cristobal/projects/WheelCommunitySite/post.html`

Reads `?id=` from the query string, calls `GET /api/posts?id=X`, and renders the post using the same section markup/classes as `posts/post-template.html`: post-header with type badge, the "Market Context" `context-box` only if non-empty, then watchlist-table + setup-cards (Monday) / setup-cards (Tuesday) / open-positions table + closed-trades table + P&L summary (Friday), then the closing-note `context-box` (only if non-empty), disclaimer, and post-nav back link. Shows a "Post not found" state on 404/error/missing `id`, styled with `.empty-state` from `setups.html`.

`pnl`/`outcome` on `closedTrades` are read as-is (already computed by `post-generator.html` at publish time per the spec) — not recomputed here.

- [ ] **Step 1: Create `post.html`**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>Loading… | PercentWins</title>
  <meta name="description" content="Weekly options income setups from PercentWins."/>
  <link rel="stylesheet" href="styles.css"/>
  <style>
    .post-header {
      background: linear-gradient(135deg, var(--purple-deep) 0%, var(--purple-core) 100%);
      padding: 60px 0 52px;
    }
    .post-header .breadcrumb { font-size: 0.8rem; color: rgba(255,255,255,0.45); margin-bottom: 16px; }
    .post-header .breadcrumb a { color: rgba(255,255,255,0.55); transition: color 0.2s; }
    .post-header .breadcrumb a:hover { color: #fff; }
    .post-header h1 { color: #fff; font-size: clamp(1.6rem, 4vw, 2.4rem); margin-bottom: 16px; }
    .post-header .post-info { display: flex; align-items: center; gap: 20px; flex-wrap: wrap; }
    .badge { display: inline-flex; align-items: center; gap: 6px; padding: 5px 14px; border-radius: 100px; font-size: 0.75rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; }
    .badge-monday  { background: rgba(255,255,255,0.12); color: var(--gold-light); }
    .badge-tuesday { background: rgba(255,255,255,0.12); color: #FFD97D; }
    .badge-friday  { background: rgba(255,255,255,0.12); color: #7DFFC4; }
    .post-date-text { color: rgba(255,255,255,0.5); font-size: 0.85rem; }
    .post-body { max-width: 780px; margin: 0 auto; padding: 60px 24px 80px; }
    .context-box { background: var(--purple-ghost); border-left: 4px solid var(--purple-mid); border-radius: 0 var(--radius) var(--radius) 0; padding: 20px 24px; margin-bottom: 40px; }
    .context-box .label { font-size: 0.72rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--purple-mid); margin-bottom: 8px; }
    .context-box p { margin: 0; font-size: 0.95rem; }
    .watchlist-table { width: 100%; border-collapse: collapse; margin: 32px 0; font-size: 0.9rem; border-radius: var(--radius-lg); overflow: hidden; box-shadow: var(--shadow-sm); }
    .watchlist-table thead tr { background: var(--purple-core); color: #fff; }
    .watchlist-table th { padding: 13px 16px; text-align: left; font-size: 0.75rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; white-space: nowrap; }
    .watchlist-table td { padding: 14px 16px; border-bottom: 1px solid var(--gray-border); color: var(--text-body); vertical-align: top; }
    .watchlist-table tbody tr:last-child td { border-bottom: none; }
    .watchlist-table tbody tr:nth-child(even) { background: var(--gray-light); }
    .watchlist-table tbody tr:hover { background: var(--purple-ghost); }
    .ticker { font-weight: 700; font-family: 'Inter', monospace; color: var(--purple-core); font-size: 0.95rem; }
    .premium-pct { font-weight: 700; color: #2D9B6F; }
    .my-pick { display: inline-block; background: var(--gold); color: #fff; font-size: 0.65rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; padding: 2px 8px; border-radius: 4px; margin-left: 6px; vertical-align: middle; }
    .setup-cards { display: flex; flex-direction: column; gap: 20px; margin: 36px 0; }
    .setup-card { border: 1px solid var(--gray-border); border-radius: var(--radius-lg); overflow: hidden; }
    .setup-card-header { display: flex; align-items: center; justify-content: space-between; padding: 16px 24px; background: var(--purple-ghost); border-bottom: 1px solid var(--gray-border); }
    .setup-card-header .ticker-large { font-family: 'Playfair Display', serif; font-size: 1.3rem; font-weight: 700; color: var(--purple-core); }
    .setup-card-header .price { font-size: 0.85rem; color: var(--text-muted); }
    .setup-card-body { padding: 20px 24px; }
    .setup-meta { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin-bottom: 16px; }
    .setup-meta-item label { display: block; font-size: 0.68rem; font-weight: 700; letter-spacing: 0.09em; text-transform: uppercase; color: var(--text-muted); margin-bottom: 4px; }
    .setup-meta-item span { font-weight: 600; color: var(--text-dark); font-size: 0.95rem; }
    .setup-meta-item .green { color: #2D9B6F; }
    .setup-why { font-size: 0.88rem; color: var(--text-body); background: var(--gray-light); border-radius: var(--radius); padding: 14px 16px; line-height: 1.6; margin: 0; }
    .setup-why strong { color: var(--text-dark); }
    .positions-table { width: 100%; border-collapse: collapse; margin: 32px 0; font-size: 0.88rem; border-radius: var(--radius-lg); overflow: hidden; box-shadow: var(--shadow-sm); }
    .positions-table thead tr { background: #1E6B4A; color: #fff; }
    .positions-table th { padding: 13px 16px; text-align: left; font-size: 0.75rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }
    .positions-table td { padding: 14px 16px; border-bottom: 1px solid var(--gray-border); }
    .positions-table tbody tr:last-child td { border-bottom: none; }
    .positions-table tbody tr:nth-child(even) { background: var(--gray-light); }
    .action-keep { color: #2D9B6F; font-weight: 700; }
    .action-close { color: #D95353; font-weight: 700; }
    .action-roll { color: var(--gold); font-weight: 700; }
    .pnl-win { color: #2D9B6F; font-weight: 700; }
    .pnl-loss { color: #D95353; font-weight: 700; }
    .pnl-summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0; margin-top: 0; border: 1px solid var(--gray-border); border-radius: 0 0 var(--radius-lg) var(--radius-lg); overflow: hidden; }
    .pnl-summary-item { padding: 18px 16px; text-align: center; background: #FAFAFA; border-right: 1px solid var(--gray-border); }
    .pnl-summary-item:last-child { border-right: none; }
    .pnl-label { font-size: 0.7rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--text-muted); margin-bottom: 6px; }
    .pnl-value { font-size: 1.3rem; font-weight: 700; color: var(--text-dark); }
    .post-nav { display: flex; justify-content: space-between; align-items: center; gap: 16px; margin-top: 60px; padding-top: 32px; border-top: 1px solid var(--gray-border); }
    .post-nav a { display: flex; align-items: center; gap: 8px; font-size: 0.88rem; font-weight: 600; color: var(--purple-mid); transition: color 0.2s; }
    .post-nav a:hover { color: var(--purple-core); }
    .empty-state { text-align: center; padding: 60px 20px; color: var(--text-muted); }
    @media (max-width: 640px) {
      .setup-meta { grid-template-columns: repeat(2, 1fr); }
      .watchlist-table, .positions-table { font-size: 0.78rem; }
      .watchlist-table th, .watchlist-table td,
      .positions-table th, .positions-table td { padding: 9px 9px; }
      .pnl-summary { grid-template-columns: repeat(2, 1fr); }
      .pnl-summary-item:nth-child(2) { border-right: none; }
      .pnl-summary-item:nth-child(3) { border-top: 1px solid var(--gray-border); }
    }
  </style>
</head>
<body>

  <nav class="nav">
    <div class="nav-inner">
      <a href="index.html" class="nav-logo">Percent<span>Wins</span></a>
      <ul class="nav-links">
        <li><a href="index.html">Home</a></li>
        <li><a href="setups.html">Setups</a></li>
        <li><a href="how-i-trade.html">How I Trade</a></li>
        <li><a href="about.html">About</a></li>
        <li><a href="index.html#subscribe" class="nav-cta">Get Free Setups</a></li>
      </ul>
    </div>
  </nav>

  <section class="post-header" id="post-header" style="display:none;">
    <div class="container">
      <div class="breadcrumb"><a href="setups.html">← All Setups</a></div>
      <h1 id="post-title"></h1>
      <div class="post-info">
        <span class="badge" id="post-badge"></span>
        <span class="post-date-text" id="post-date-text"></span>
      </div>
    </div>
  </section>

  <article class="post-body" id="post-content" style="display:none;"></article>

  <div class="empty-state" id="not-found" style="display:none;">
    <p style="font-size:1.1rem; margin-bottom:8px;">Post not found.</p>
    <p><a href="setups.html">← Back to All Setups</a></p>
  </div>

  <footer class="footer">
    <div class="container">
      <div class="footer-inner">
        <div class="footer-brand">
          <div class="nav-logo">Percent<span>Wins</span></div>
          <p>Weekly options income setups for traders who focus on percentage returns, not dollar amounts.</p>
        </div>
        <div class="footer-links">
          <a href="index.html">Home</a>
          <a href="setups.html">Setups</a>
          <a href="how-i-trade.html">How I Trade</a>
          <a href="about.html">About</a>
        </div>
      </div>
      <div class="footer-bottom">
        <p>© 2026 PercentWins. All rights reserved.</p>
        <p>Nothing on this site is financial advice. Not a registered investment advisor. For educational purposes only. Trading options involves substantial risk of loss.</p>
      </div>
    </div>
  </footer>

  <script>
    var TYPE_INFO = {
      monday:  { heading: 'Monday Watchlist', badgeCls: 'badge-monday',  badgeLabel: '📊 Wheel Watchlist' },
      tuesday: { heading: 'Tuesday Setups',   badgeCls: 'badge-tuesday', badgeLabel: '⚡ Fresh Setups' },
      friday:  { heading: 'Friday Update',    badgeCls: 'badge-friday',  badgeLabel: '📋 Position Update' }
    };

    var CLOSING_LABELS = {
      monday: 'My Plan This Week',
      tuesday: "New Entries I'm Watching",
      friday: "What I'm Doing Next"
    };

    var MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    var MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    var DAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

    function esc(str) {
      var div = document.createElement('div');
      div.textContent = str == null ? '' : String(str);
      return div.innerHTML;
    }

    function parseDate(dateStr) {
      var parts = dateStr.split('-').map(Number);
      return new Date(parts[0], parts[1] - 1, parts[2]);
    }

    function shortDate(dateStr) {
      var d = parseDate(dateStr);
      return MONTHS_SHORT[d.getMonth()] + ' ' + d.getDate();
    }

    function fullDate(dateStr) {
      var d = parseDate(dateStr);
      return DAYS[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
    }

    function actionClass(action) {
      if (action === 'HOLD') return 'action-keep';
      if (action === 'CLOSE') return 'action-close';
      return 'action-roll';
    }

    function renderWatchlistSection(setups) {
      var watchlist = setups.filter(function(s) { return s.kind === 'watchlist'; });
      if (watchlist.length === 0) return '';

      var rows = watchlist.map(function(s) {
        return '<tr>' +
          '<td><span class="ticker">' + esc((s.ticker || '').toUpperCase()) + '</span>' +
          (s.isPick ? ' <span class="my-pick">My Pick</span>' : '') + '</td>' +
          '<td>$' + esc(s.price) + '</td>' +
          '<td>$' + esc(s.strike) + '</td>' +
          '<td>' + esc(s.expiration) + '</td>' +
          '<td>$' + esc(s.premium) + '</td>' +
          '<td><span class="premium-pct">' + esc(s.premiumPct) + '%</span></td>' +
          '<td>' + esc(s.ivRank) + '</td>' +
          '</tr>';
      }).join('');

      var cards = watchlist.map(function(s) {
        return '<div class="setup-card">' +
          '<div class="setup-card-header"><div>' +
          '<div class="ticker-large">' + esc((s.ticker || '').toUpperCase()) + '</div>' +
          '<div class="price">Current price: $' + esc(s.price) + '</div>' +
          '</div></div>' +
          '<div class="setup-card-body">' +
          '<div class="setup-meta">' +
          '<div class="setup-meta-item"><label>Strike</label><span>$' + esc(s.strike) + '</span></div>' +
          '<div class="setup-meta-item"><label>Expiration</label><span>' + esc(s.expiration) + '</span></div>' +
          '<div class="setup-meta-item"><label>Premium</label><span class="green">$' + esc(s.premium) + ' / ' + esc(s.premiumPct) + '%</span></div>' +
          '<div class="setup-meta-item"><label>IV Rank</label><span>' + esc(s.ivRank) + '</span></div>' +
          '</div>' +
          '<p class="setup-why"><strong>Why I like it:</strong> ' + esc(s.note) + '</p>' +
          '</div></div>';
      }).join('');

      return '<h2 style="margin-bottom:8px;">This Week\'s Watchlist</h2>' +
        '<p style="color:var(--text-muted); font-size:0.9rem; margin-bottom:0;">Strikes and premiums based on closing prices Friday. Always verify before entering.</p>' +
        '<table class="watchlist-table"><thead><tr><th>Ticker</th><th>Price</th><th>Strike</th><th>Expiration</th><th>Premium</th><th>Premium %</th><th>IV Rank</th></tr></thead><tbody>' + rows + '</tbody></table>' +
        '<h2 style="margin-bottom:8px; margin-top:52px;">The Breakdown</h2>' +
        '<div class="setup-cards">' + cards + '</div>';
    }

    function renderTuesdaySection(setups) {
      var tuesday = setups.filter(function(s) { return s.kind === 'tuesday-setup'; });
      if (tuesday.length === 0) return '';

      var cards = tuesday.map(function(s) {
        return '<div class="setup-card">' +
          '<div class="setup-card-header"><div>' +
          '<div class="ticker-large">' + esc((s.ticker || '').toUpperCase()) + '</div>' +
          '<div class="price">Current price: $' + esc(s.price) + '</div>' +
          '</div></div>' +
          '<div class="setup-card-body">' +
          '<div class="setup-meta">' +
          '<div class="setup-meta-item"><label>Strike</label><span>$' + esc(s.strike) + '</span></div>' +
          '<div class="setup-meta-item"><label>Expiration</label><span>' + esc(s.expiration) + '</span></div>' +
          '<div class="setup-meta-item"><label>Premium %</label><span class="green">' + esc(s.premiumPct) + '%</span></div>' +
          '<div class="setup-meta-item"><label>IV Rank</label><span>' + esc(s.ivRank) + '</span></div>' +
          '</div>' +
          '<p class="setup-why"><strong>Why it showed up:</strong> ' + esc(s.note) + '</p>' +
          '</div></div>';
      }).join('');

      return '<h2 style="margin-bottom:8px;">Mid-Week Setups</h2><div class="setup-cards">' + cards + '</div>';
    }

    function renderTradesEntered(setups) {
      var trades = setups.filter(function(s) { return s.kind === 'entered'; });
      if (trades.length === 0) return '';

      var notes = '';
      var rows = trades.map(function(s) {
        var ticker = (s.ticker || '').toUpperCase();
        var type = s.optionType || '';
        var contracts = s.contracts || '1';
        var isShares = type === 'Got Shares';
        var strikeDisplay = type === 'Credit Spread'
          ? (s.strike ? '$' + esc(s.strike) : '-') + (s.strike2 ? ' / $' + esc(s.strike2) : '')
          : '$' + esc(s.strike);
        var contractsLabel = isShares
          ? contracts + ' shares'
          : contracts + ' contract' + (contracts !== '1' ? 's' : '');

        if (s.note) notes += '<p><strong>' + esc(ticker) + ':</strong> ' + esc(s.note) + '</p>\n';

        return '<tr>' +
          '<td><span class="ticker">' + esc(ticker) + '</span></td>' +
          '<td>' + esc(type) + '</td>' +
          '<td>' + esc(contractsLabel) + '</td>' +
          '<td>' + strikeDisplay + '</td>' +
          '<td>' + (isShares ? '—' : esc(s.expiration)) + '</td>' +
          '<td>' + (isShares ? '—' : '$' + esc(s.premium)) + '</td>' +
          '<td>' + (isShares ? '—' : '<span class="premium-pct">' + esc(s.premiumPct) + '%</span>') + '</td>' +
          '</tr>';
      }).join('');

      return '<h2 style="margin-bottom:8px;margin-top:52px;color:#2D9B6F;">Trades I Entered</h2>' +
        '<table class="positions-table" style="background:#1E6B4A;">' +
        '<thead style="background:#1E6B4A;"><tr><th>Ticker</th><th>Type</th><th>Size</th><th>Strike</th><th>Expiration</th><th>Premium $</th><th>Premium %</th></tr></thead>' +
        '<tbody>' + rows + '</tbody></table>' +
        (notes ? '<div class="context-box" style="margin-top:20px;border-color:#2D9B6F;"><div class="label" style="color:#2D9B6F;">Entry Notes</div>' + notes + '</div>' : '');
    }

    function renderOpenPositions(setups) {
      var positions = setups.filter(function(s) { return s.kind === 'open-position'; });
      if (positions.length === 0) return '';

      var notes = '';
      var rows = positions.map(function(s) {
        var ticker = (s.ticker || '').toUpperCase();
        if (s.note) notes += '<p><strong>' + esc(ticker) + ':</strong> ' + esc(s.note) + '</p>\n';
        return '<tr>' +
          '<td><span class="ticker">' + esc(ticker) + '</span></td>' +
          '<td>' + esc(s.optionType) + '</td>' +
          '<td>$' + esc(s.strike) + '</td>' +
          '<td>' + esc(s.expiration) + '</td>' +
          '<td>$' + esc(s.premium) + '</td>' +
          '<td>$' + esc(s.currentValue) + '</td>' +
          '<td><span class="' + actionClass(s.action) + '">' + esc(s.action) + '</span></td>' +
          '</tr>';
      }).join('');

      return '<h2 style="margin-bottom:8px;">Open Positions</h2>' +
        '<table class="positions-table"><thead><tr><th>Ticker</th><th>Type</th><th>Strike</th><th>Expiration</th><th>Premium In</th><th>Current</th><th>Action</th></tr></thead><tbody>' + rows + '</tbody></table>' +
        (notes ? '<div class="context-box" style="margin-top:28px;"><div class="label">Position Notes</div>' + notes + '</div>' : '');
    }

    function renderClosedTrades(closedTrades) {
      if (!closedTrades || closedTrades.length === 0) return '';

      var totalPnL = 0, wins = 0, losses = 0;
      var rows = closedTrades.map(function(t) {
        var ticker = (t.ticker || '').toUpperCase();
        var type = t.optionType || '';
        var size = t.contracts || '1';
        var isShares = type === 'Got Shares';
        var sizeDisplay = isShares ? size + ' shares' : size + ' contract' + (size !== '1' ? 's' : '');
        var col4 = isShares ? '—' : '$' + esc(t.closedPrice);

        var pnl = parseFloat(t.pnl);
        var pnlClass = t.outcome === 'win' ? 'pnl-win' : t.outcome === 'loss' ? 'pnl-loss' : '';
        var pnlStr = '—';
        if (!isNaN(pnl)) {
          pnlStr = (pnl >= 0 ? '+$' : '-$') + Math.abs(pnl).toFixed(2);
          totalPnL += pnl;
          if (t.outcome === 'win') wins++; else if (t.outcome === 'loss') losses++;
        }

        return '<tr>' +
          '<td><span class="ticker">' + esc(ticker) + '</span></td>' +
          '<td>' + esc(type) + '</td>' +
          '<td>' + esc(sizeDisplay) + '</td>' +
          '<td>$' + esc(t.strike) + '</td>' +
          '<td>$' + esc(t.premiumCollected) + '</td>' +
          '<td>' + col4 + '</td>' +
          '<td class="' + pnlClass + '">' + pnlStr + '</td>' +
          '</tr>';
      }).join('');

      var totalTrades = wins + losses;
      var winRate = totalTrades > 0 ? Math.round(wins / totalTrades * 100) + '%' : '—';
      var totalClass = totalPnL >= 0 ? 'pnl-win' : 'pnl-loss';
      var totalStr = (totalPnL >= 0 ? '+$' : '-$') + Math.abs(totalPnL).toFixed(2);

      return '<h2 style="margin-bottom:8px;margin-top:52px;color:var(--gold);">Closed This Week</h2>' +
        '<p style="color:var(--text-muted);font-size:0.9rem;margin-bottom:0;">Realized P&amp;L — options and stock positions closed this week.</p>' +
        '<table class="positions-table" style="margin-top:20px;"><thead style="background:#8B5E1A;"><tr><th>Ticker</th><th>Type</th><th>Size</th><th>Strike / Bought</th><th>Premium In / Sold</th><th>Closed At</th><th>P&amp;L</th></tr></thead><tbody>' + rows + '</tbody></table>' +
        '<div class="pnl-summary">' +
        '<div class="pnl-summary-item"><div class="pnl-label">Total P&amp;L</div><div class="pnl-value ' + totalClass + '">' + totalStr + '</div></div>' +
        '<div class="pnl-summary-item"><div class="pnl-label">Wins</div><div class="pnl-value pnl-win">' + wins + '</div></div>' +
        '<div class="pnl-summary-item"><div class="pnl-label">Losses</div><div class="pnl-value pnl-loss">' + losses + '</div></div>' +
        '<div class="pnl-summary-item"><div class="pnl-label">Win Rate</div><div class="pnl-value">' + winRate + '</div></div>' +
        '</div>';
    }

    function renderPost(post, setups, closedTrades) {
      var info = TYPE_INFO[post.type] || TYPE_INFO.monday;

      document.title = (post.headline || info.heading) + ' | PercentWins';
      document.getElementById('post-title').textContent = info.heading + ' — ' + shortDate(post.date) + ': ' + (post.headline || '');

      var badge = document.getElementById('post-badge');
      badge.className = 'badge ' + info.badgeCls;
      badge.textContent = info.badgeLabel;
      document.getElementById('post-date-text').textContent = fullDate(post.date);
      document.getElementById('post-header').style.display = '';

      var html = '';

      if (post.marketContext && post.marketContext.trim()) {
        html += '<div class="context-box"><div class="label">Market Context</div><p>' + esc(post.marketContext) + '</p></div>';
      }

      if (post.type === 'monday') {
        html += renderWatchlistSection(setups);
        html += renderTradesEntered(setups);
      } else if (post.type === 'tuesday') {
        html += renderTuesdaySection(setups);
        html += renderTradesEntered(setups);
      } else if (post.type === 'friday') {
        html += renderOpenPositions(setups);
        html += renderClosedTrades(closedTrades);
      }

      if (post.closingNote && post.closingNote.trim()) {
        html += '<div class="context-box" style="margin-top:40px; border-color: var(--gold);">' +
          '<div class="label" style="color:var(--gold);">' + esc(CLOSING_LABELS[post.type] || 'My Plan') + '</div>' +
          '<p>' + esc(post.closingNote) + '</p></div>';
      }

      html += '<div class="disclaimer-box" style="margin-top:32px;">' +
        'Not financial advice. These are setups I\'m personally considering — not recommendations. ' +
        'Always do your own research. Trading options involves substantial risk of loss.</div>';

      html += '<div class="post-nav"><a href="setups.html">← Back to All Setups</a></div>';

      var content = document.getElementById('post-content');
      content.innerHTML = html;
      content.style.display = '';
    }

    function showNotFound() {
      document.getElementById('not-found').style.display = 'block';
    }

    async function loadPost() {
      var params = new URLSearchParams(window.location.search);
      var id = params.get('id');
      if (!id) {
        showNotFound();
        return;
      }

      try {
        var res = await fetch('/api/posts?id=' + encodeURIComponent(id));
        if (!res.ok) {
          showNotFound();
          return;
        }
        var data = await res.json();
        renderPost(data.post, data.setups || [], data.closedTrades || []);
      } catch (err) {
        showNotFound();
      }
    }

    loadPost();
  </script>
</body>
</html>
```

- [ ] **Step 2: Manually verify in a browser**

Run: open `post.html` in a browser with no `id` in the URL. Expected: the "Post not found." message shows (no `id` query param), and the page doesn't error in the console.

Then open `post.html?id=2026-06-15-monday-watchlist`, open the console, and run (this re-invokes `loadPost()` after stubbing `fetch` — note that the page's first automatic `loadPost()` call already ran against the real, unmocked endpoint and likely showed "Post not found", which this overrides):

```js
window.fetch = () => Promise.resolve({
  ok: true,
  json: async () => ({
    post: {
      id: '2026-06-15-monday-watchlist',
      type: 'monday',
      date: '2026-06-15',
      headline: '4 Setups Worth Selling This Week',
      marketContext: 'Market was choppy into the close, VIX ticked up to 18.',
      closingNote: 'Watching AAPL and MSFT for entries next week.'
    },
    setups: [
      { kind: 'watchlist', ticker: 'aapl', price: '210.50', strike: '205', expiration: 'Jun 20', premium: '1.20', premiumPct: '0.6', ivRank: '45', note: 'Strong support at 205.', isPick: true },
      { kind: 'entered', ticker: 'msft', optionType: 'Cash-Secured Put', contracts: '2', strike: '420', expiration: 'Jun 20', premium: '3.50', premiumPct: '0.8', note: 'Sold into strength.' },
      { kind: 'entered', ticker: 'tsla', optionType: 'Got Shares', contracts: '100', strike: '180.00', note: '' }
    ],
    closedTrades: []
  })
});
await loadPost();

document.getElementById('not-found').style.display
// → "none"
document.title
// → "4 Setups Worth Selling This Week | PercentWins"
document.getElementById('post-title').textContent
// → "Monday Watchlist — Jun 15: 4 Setups Worth Selling This Week"
document.getElementById('post-badge').textContent
// → "📊 Wheel Watchlist"
document.getElementById('post-date-text').textContent
// → "Monday, June 15, 2026"
document.querySelectorAll('.watchlist-table tbody tr').length
// → 1
document.querySelector('.my-pick').textContent
// → "My Pick"
document.querySelectorAll('.setup-card').length
// → 1
document.querySelectorAll('#post-content table.positions-table tbody tr').length
// → 2 (Trades I Entered: MSFT + TSLA)
document.querySelector('.context-box .label').textContent
// → "Market Context"
document.querySelector('.disclaimer-box') !== null
// → true
```

Then test the Friday rendering with closed trades (reload the page first, navigate to `post.html?id=2026-06-12-friday-update`, and run):

```js
window.fetch = () => Promise.resolve({
  ok: true,
  json: async () => ({
    post: {
      id: '2026-06-12-friday-update',
      type: 'friday',
      date: '2026-06-12',
      headline: 'Closing the Week Up',
      marketContext: '',
      closingNote: 'Rolling the AAPL position next week.'
    },
    setups: [
      { kind: 'open-position', ticker: 'aapl', optionType: 'CSP', strike: '205', expiration: 'Jun 20', premium: '1.20', currentValue: '0.40', action: 'HOLD', note: 'Comfortable holding through expiration.' }
    ],
    closedTrades: [
      { ticker: 'nvda', optionType: 'CSP', contracts: '1', strike: '900', premiumCollected: '12.00', closedPrice: '4.00', pnl: 800, outcome: 'win' },
      { ticker: 'amd', optionType: 'Got Shares', contracts: '100', strike: '150.00', premiumCollected: '145.00', closedPrice: '', pnl: -500, outcome: 'loss' }
    ]
  })
});
await loadPost();

document.querySelectorAll('.context-box').length
// → 1 (only the closing-note box; marketContext is empty, so no Market Context box)
document.querySelectorAll('table.positions-table')[0].querySelectorAll('tbody tr').length
// → 1 (Open Positions)
document.querySelector('.action-keep').textContent
// → "HOLD"
document.querySelectorAll('table.positions-table')[1].querySelectorAll('tbody tr').length
// → 2 (Closed This Week)
document.querySelectorAll('.pnl-value')[0].textContent
// → "+$300.00" (800 - 500)
document.querySelectorAll('.pnl-value')[0].className
// → "pnl-value pnl-win"
document.querySelectorAll('.pnl-value')[3].textContent
// → "50%" (1 win, 1 loss)
document.querySelector('.context-box .label').textContent
// → "What I'm Doing Next"
```

Expected: all values above match exactly, with the page visually showing a styled post matching the purple/gold theme.

- [ ] **Step 3: Commit**

```bash
git add post.html
git commit -m "feat: add post.html to render dynamic posts"
```

---

## Task 19: New `docs/SHEETS_SETUP.md`

**Files:**
- Create: `/Users/cristobal/projects/WheelCommunitySite/docs/SHEETS_SETUP.md`

One-time setup guide for the Google Sheet + Vercel environment variables, mirroring `SPXSpreadsStrategy/.claude/worktrees/google-sheets-sync/docs/SHEETS_SETUP.md`, adapted for the `Posts`/`Setups`/`ClosedTrades` tabs and `PUBLISH_KEY`.

- [ ] **Step 1: Create `docs/SHEETS_SETUP.md`**

```markdown
# Google Sheets Sync — Setup

One-time setup (~15 minutes) to enable publishing posts from `post-generator.html`
to a Google Sheet, served by `setups.html` and `post.html`.

## 1. Create a Google Cloud service account

1. Go to https://console.cloud.google.com/ and create a new project (or reuse one).
2. Enable the **Google Sheets API** for the project (APIs & Services > Library).
3. Go to APIs & Services > Credentials > Create Credentials > Service Account.
4. Open the new service account > Keys > Add Key > Create new key > JSON.
   Download the JSON file — it contains `client_email` and `private_key`.

## 2. Create the Google Sheet

1. Create a new Google Sheet.
2. Rename the first tab to `Posts`. In row 1, add these headers (one per column, A–H):
   ```
   id  type  date  headline  marketContext  closingNote  createdAt  updatedAt
   ```
3. Add a second tab named `Setups`. In row 1, add these headers (A–R):
   ```
   id  postId  postDate  kind  ticker  price  optionType  strike  strike2  expiration  contracts  premium  premiumPct  ivRank  currentValue  action  isPick  note
   ```
4. Add a third tab named `ClosedTrades`. In row 1, add these headers (A–K):
   ```
   id  postId  postDate  ticker  optionType  contracts  strike  premiumCollected  closedPrice  pnl  outcome
   ```
5. Click **Share**, and share the sheet with the service account's `client_email`
   (from the downloaded JSON) as **Editor**.
6. Copy the Sheet ID from the URL: `https://docs.google.com/spreadsheets/d/<SHEET_ID>/edit`.

## 3. Configure Vercel environment variables

In the Vercel project settings (Settings > Environment Variables), add:

| Name | Value |
|---|---|
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | `client_email` from the JSON key |
| `GOOGLE_PRIVATE_KEY` | `private_key` from the JSON key (keep the `\n` line breaks) |
| `SHEET_ID` | the Sheet ID from step 2.6 |
| `PUBLISH_KEY` | any password-like string you choose |

## 4. Enable publishing in `post-generator.html`

Open `post-generator.html` > Settings > paste the same value you used for
`PUBLISH_KEY` into the "Publish Key" field. It's saved in your browser's
`localStorage` and sent as the `X-Publish-Key` header on Publish/Update/Delete
requests.

That's it — posts published from `post-generator.html` will now appear on
`setups.html` and render at `post.html?id=...`.
```

- [ ] **Step 2: Commit**

```bash
git add docs/SHEETS_SETUP.md
git commit -m "docs: add Google Sheets setup guide for dynamic post publishing"
```

---
