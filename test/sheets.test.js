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
