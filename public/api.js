// Client for the Fitbet API. With the server running it talks HTTP (native
// apps can call the same endpoints). The static GitHub Pages build sets
// <meta name="fitbet-backend" content="local"> and runs the API in the browser.
import { ApiError } from './api-error.js';
import { createLocalApi, browserStores } from './local-api.js';

export { ApiError };
export const backend = document.querySelector('meta[name="fitbet-backend"]')?.content === 'local' ? 'local' : 'server';

async function request(method, path, body, headers = {}) {
  const init = { method, credentials: 'same-origin', headers: { ...headers } };
  if (body instanceof Blob) {
    init.body = body;
  } else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers['Content-Type'] = 'application/json';
  }
  let res;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError(0, 'Can’t reach Fitbet. Check your connection and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || `Request failed (${res.status}).`);
  return data;
}

const serverApi = {
  mode: 'server',
  me: () => request('GET', '/api/me'),
  users: () => request('GET', '/api/users'),
  signIn: (handle, name) => request('POST', '/api/session', { handle, name }),
  signOut: () => request('POST', '/api/logout'),
  markets: (status) => request('GET', `/api/markets${status ? `?status=${status}` : ''}`),
  market: (id) => request('GET', `/api/markets/${id}`),
  createMarket: (m) => request('POST', '/api/markets', m),
  bet: (id, stake) => request('POST', `/api/markets/${id}/bets`, stake),
  resolve: (id, outcome) => request('POST', `/api/markets/${id}/resolve`, { outcome }),
  ledger: () => request('GET', '/api/ledger'),
  obligation: (id) => request('GET', `/api/obligations/${id}`),
  sendProof: (id, blob, { kind, repsCounted, note }) =>
    request('POST', `/api/obligations/${id}/proofs`, blob, {
      'Content-Type': (blob.type || 'video/webm').split(';')[0],
      'X-Proof-Kind': kind,
      'X-Reps-Counted': repsCounted == null ? '' : String(repsCounted),
      'X-Note': encodeURIComponent(note || ''),
    }),
  review: (proofId, decision, note) => request('POST', `/api/proofs/${proofId}/review`, { decision, note }),
  signal: (id, type, payload) => request('POST', `/api/obligations/${id}/live/signal`, { type, payload }),
};

export const api = backend === 'local' ? createLocalApi(browserStores()) : serverApi;
