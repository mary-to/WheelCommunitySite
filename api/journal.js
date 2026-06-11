import { getValues } from './_lib/sheets.js';
import { rowToClosedTrade } from './_lib/posts.js';
import { CLOSED_TRADES_RANGE, CACHE_HEADER, hasGoogleEnv } from './posts.js';

export default async function handler(req, res) {
  const env = process.env;

  try {
    if (req.method !== 'GET') {
      res.status(405).json({ error: 'method not allowed' });
      return;
    }

    res.setHeader('Cache-Control', CACHE_HEADER);

    if (!hasGoogleEnv(env)) {
      res.status(200).json({ closedTrades: [] });
      return;
    }

    const rows = await getValues(env, CLOSED_TRADES_RANGE);
    const closedTrades = rows.slice(1)
      .map(rowToClosedTrade)
      .sort((a, b) => {
        if (a.postDate !== b.postDate) return b.postDate.localeCompare(a.postDate);
        return b.id.localeCompare(a.id);
      });

    res.status(200).json({ closedTrades });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}
