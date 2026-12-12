// Admin login: one password (the ADMIN_PASSWORD secret) and a signed cookie.
// The cookie holds an expiry time and an HMAC of it keyed by the password, so changing the password
// signs everyone out. "Log out" changes the session version kept in KV, which is part of the signature, so copies of the
// cookie stop working too. The cookie is HttpOnly, Secure and SameSite=Strict.

export const COOKIE = 'cp_admin';
export const SESSION_SECONDS = 7 * 86400;

const enc = new TextEncoder();

export function safeEqual(a, b) {
  const x = enc.encode(String(a)), y = enc.encode(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
  return [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const signed = (exp, version) => `admin-session:${exp}${version ? `:${version}` : ''}`;

export async function makeSession(password, nowMs = Date.now(), version = '') {
  const exp = String(Math.floor(nowMs / 1000) + SESSION_SECONDS);
  return `${exp}.${await hmacHex(password, signed(exp, version))}`;
}

export async function checkSession(password, value, nowMs = Date.now(), version = '') {
  if (!password || !value) return false;
  const [exp, sig] = String(value).split('.');
  if (!/^\d{9,12}$/.test(exp || '') || !sig) return false;
  if (Number(exp) < Math.floor(nowMs / 1000)) return false;
  return safeEqual(sig, await hmacHex(password, signed(exp, version)));
}

export function readCookie(request, name = COOKIE) {
  const raw = request.headers.get('Cookie') || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}

export function sessionCookie(value) {
  return `${COOKIE}=${value}; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_SECONDS}`;
}
export const clearCookie = () => `${COOKIE}=; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
