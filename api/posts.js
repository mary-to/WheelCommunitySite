import { getValues, appendRows, updateValues, clearValues } from './_lib/sheets.js';
import { checkPublishKey } from './_lib/auth.js';
import {
  makePostId, makeExcerpt, colLetter,
  POSTS_COLUMNS, SETUPS_COLUMNS, CLOSED_TRADES_COLUMNS,
  postToRow, rowToPost, setupToRow, rowToSetup, closedTradeToRow, rowToClosedTrade
} from './_lib/posts.js';

export const POSTS_RANGE = `Posts!A:${colLetter(POSTS_COLUMNS.length)}`;
export const SETUPS_RANGE = `Setups!A:${colLetter(SETUPS_COLUMNS.length)}`;
export const CLOSED_TRADES_RANGE = `ClosedTrades!A:${colLetter(CLOSED_TRADES_COLUMNS.length)}`;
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
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.id.localeCompare(a.id);
    });

  res.status(200).json({ posts });
}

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
