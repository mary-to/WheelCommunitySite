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
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.id.localeCompare(a.id);
    });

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
