const DAY = 24 * 60 * 60 * 1000;
export const TOKEN_KEY = 'instagram-token';

async function seedFingerprint(token) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function tokenState(env) {
  if (!env.INSTAGRAM_AUTH) throw new Error('Instagram token storage is not configured.');
  const seed = env.INSTAGRAM_ACCESS_TOKEN;
  if (!seed) throw new Error('Instagram API is not configured.');
  const fingerprint = await seedFingerprint(seed);
  const saved = await env.INSTAGRAM_AUTH.get(TOKEN_KEY, 'json');
  if (saved?.seedFingerprint === fingerprint && saved.accessToken) return saved;
  // A changed Secret starts a new lifecycle without reusing an older KV token.
  // Wait at least 24 hours before refreshing a newly generated long-lived token.
  const state = {
    accessToken: seed,
    seedFingerprint: fingerprint,
    refreshedAt: null,
    expiresAt: null,
    nextRefreshAt: Date.now() + DAY,
  };
  await env.INSTAGRAM_AUTH.put(TOKEN_KEY, JSON.stringify(state));
  return state;
}

export async function getInstagramToken(env) {
  return (await tokenState(env)).accessToken;
}

export async function refreshInstagramToken(env) {
  const state = await tokenState(env);
  if (Date.now() < state.nextRefreshAt) return { status: 'not-due', nextRefreshAt: state.nextRefreshAt };
  const url = new URL('https://graph.instagram.com/refresh_access_token');
  url.searchParams.set('grant_type', 'ig_refresh_token');
  url.searchParams.set('access_token', state.accessToken);
  let response, data;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(20000) });
    data = await response.json();
  } catch {
    throw new Error('Instagram token refresh failed: network or invalid response.');
  }
  if (!response.ok || data.error || typeof data.access_token !== 'string' || !data.access_token ||
      !Number.isFinite(data.expires_in) || data.expires_in <= 0) {
    // Never log the request URL, full response, or token.
    const code = Number.isInteger(data.error?.code) ? data.error.code : 'unknown';
    throw new Error(`Instagram token refresh failed: HTTP ${response.status}, code ${code}.`);
  }
  const now = Date.now();
  const lifetime = data.expires_in * 1000;
  await env.INSTAGRAM_AUTH.put(TOKEN_KEY, JSON.stringify({
    ...state,
    accessToken: data.access_token,
    refreshedAt: now,
    expiresAt: now + lifetime,
    nextRefreshAt: now + Math.min(30 * DAY, lifetime / 2),
  }));
  return { status: 'refreshed', expiresAt: now + lifetime };
}
