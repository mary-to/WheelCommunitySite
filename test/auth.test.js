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
