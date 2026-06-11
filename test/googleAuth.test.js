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
