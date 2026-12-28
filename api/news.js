import { json, news } from '../lib/market-data.js';

export default {
  async fetch(request) {
    try {
      const url = new URL(request.url);
      const force = url.searchParams.get('force') === '1';
      const topic = url.searchParams.get('topic') || 'all';
      const query = url.searchParams.get('q') || '';
      const limit = Number(url.searchParams.get('limit')) || 12;
      const articles = await news({ topic, query, limit, force });
      return json(articles, 200, force ? { noStore: true } : { maxAge: 180, swr: 300 });
    } catch (error) {
      console.error(error);
      return json({ error: 'News data is temporarily unavailable.' }, 502);
    }
  }
};
