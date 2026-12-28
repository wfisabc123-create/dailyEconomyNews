const store = new Map();
const inflight = new Map();

export async function getCached(key, ttlMs, fetcher, { force = false } = {}) {
  const now = Date.now();
  if (!force) {
    const entry = store.get(key);
    if (entry && entry.expiresAt > now) {
      return { data: entry.data, cached: true, cachedAt: entry.cachedAt };
    }
    if (inflight.has(key)) {
      const data = await inflight.get(key);
      return { data, cached: false, cachedAt: Date.now() };
    }
  }

  const promise = (async () => {
    try {
      const data = await fetcher();
      const cachedAt = Date.now();
      store.set(key, { data, cachedAt, expiresAt: cachedAt + ttlMs });
      return data;
    } catch (error) {
      // Fall back to stale cached value if available
      const stale = store.get(key);
      if (stale) {
        console.warn(`[cache] Serving stale data for "${key}" after error: ${error.message}`);
        return stale.data;
      }
      throw error;
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, promise);
  const data = await promise;
  return { data, cached: false, cachedAt: Date.now() };
}

export function cacheHeader({ maxAge = 0, swr = 0, noStore = false } = {}) {
  if (noStore || maxAge <= 0) return 'no-store, max-age=0';
  const parts = [`public`, `s-maxage=${maxAge}`];
  if (swr > 0) parts.push(`stale-while-revalidate=${swr}`);
  return parts.join(', ');
}

export function json(data, status = 200, cacheOptions = { noStore: true }) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheHeader(cacheOptions)
    }
  });
}
