import { json, searchSymbols } from '../lib/market-data.js';

export default {
  async fetch(request) {
    try {
      const url = new URL(request.url);
      const q = url.searchParams.get('q') || '';
      const results = await searchSymbols(q);
      return json(results, 200, { maxAge: 300, swr: 600 });
    } catch (error) {
      console.error(error);
      return json({ error: 'Symbol search is temporarily unavailable.' }, 502);
    }
  }
};
