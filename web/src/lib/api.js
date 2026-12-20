// Client for the Fitbet API (see worker/src/api.js).
export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function request(method, path, body, headers = {}) {
  const init = { method, credentials: 'same-origin', headers: { ...headers } };
  if (body instanceof Blob) init.body = body;
  else if (body !== undefined) {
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
  if (!res.ok) throw new ApiError(res.status, data.error || `Something went wrong (${res.status}).`);
  return data;
}

export const api = {
  me: () => request('GET', '/api/me'),
  signUp: (handle, name, passcode) => request('POST', '/api/signup', { handle, name, passcode }),
  signIn: (handle, passcode) => request('POST', '/api/login', { handle, passcode }),
  signOut: () => request('POST', '/api/logout'),
  markets: (status) => request('GET', `/api/markets${status ? `?status=${status}` : ''}`),
  market: (id) => request('GET', `/api/markets/${id}`),
  createMarket: (m) => request('POST', '/api/markets', m),
  bet: (id, stake) => request('POST', `/api/markets/${id}/bets`, stake),
  resolve: (id, outcome) => request('POST', `/api/markets/${id}/resolve`, { outcome }),
  ledger: () => request('GET', '/api/ledger'),
  obligation: (id) => request('GET', `/api/obligations/${id}`),
  sendProof: (id, blob, { kind, repsCounted, cvReps, note }) =>
    request('POST', `/api/obligations/${id}/proofs`, blob, {
      'Content-Type': (blob.type || 'video/webm').split(';')[0],
      'X-Proof-Kind': kind,
      'X-Reps-Counted': repsCounted == null ? '' : String(repsCounted),
      'X-CV-Reps': cvReps == null ? '' : String(cvReps),
      'X-Note': encodeURIComponent(note || ''),
    }),
  review: (proofId, decision, note) => request('POST', `/api/proofs/${proofId}/review`, { decision, note }),
};
