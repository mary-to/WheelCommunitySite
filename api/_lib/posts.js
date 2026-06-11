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

export const POSTS_COLUMNS = Object.freeze(['id', 'type', 'date', 'headline', 'marketContext', 'closingNote', 'createdAt', 'updatedAt']);

export const SETUPS_COLUMNS = Object.freeze([
  'id', 'postId', 'postDate', 'kind', 'ticker', 'price', 'optionType', 'strike', 'strike2',
  'expiration', 'contracts', 'premium', 'premiumPct', 'ivRank', 'currentValue', 'action', 'isPick', 'note'
]);

export const CLOSED_TRADES_COLUMNS = Object.freeze([
  'id', 'postId', 'postDate', 'ticker', 'optionType', 'contracts', 'strike',
  'premiumCollected', 'closedPrice', 'pnl', 'outcome'
]);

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
