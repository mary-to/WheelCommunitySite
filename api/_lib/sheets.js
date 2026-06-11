import { getAccessToken } from './googleAuth.js';

const BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

async function authHeaders(env, fetchImpl) {
  const privateKey = env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n');
  const token = await getAccessToken(env.GOOGLE_SERVICE_ACCOUNT_EMAIL, privateKey, fetchImpl);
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
