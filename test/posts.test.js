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
