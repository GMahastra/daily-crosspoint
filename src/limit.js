// Slows down guessing of the access key and the admin password, with Cloudflare rate limiting bindings (wrangler.toml).
// The counts are approximate and per Cloudflare location. No binding, or a broken one, means no limit: the reader
// must keep working.

export async function allowed(binding, request) {
  if (!binding) return true;
  try {
    const { success } = await binding.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' });
    return success !== false;
  } catch (err) {
    console.warn('rate limiter failed:', err && err.message);
    return true;
  }
}
