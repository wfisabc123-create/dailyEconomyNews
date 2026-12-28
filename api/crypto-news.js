import { json, news } from '../lib/market-data.js';

export default {
  async fetch(request) {
    try {
      const url = new URL(request.url);
      const force = url.searchParams.get('force') === '1';
      const articles = await news({ topic: 'crypto', limit: 8, force });
      return json(articles, 200, force ? { noStore: true } : { maxAge: 180, swr: 300 });
    } catch (error) {
      console.error(error);
      return json({ error: 'Crypto news is temporarily unavailable.' }, 502);
    }
  }
};
