import { json, events } from '../lib/market-data.js';

export default {
  async fetch(request) {
    try {
      const url = new URL(request.url);
      const force = url.searchParams.get('force') === '1';
      const items = await events({ force });
      return json(items, 200, force ? { noStore: true } : { maxAge: 900, swr: 1800 });
    } catch (error) {
      console.error(error);
      return json({ error: 'Events data is temporarily unavailable.' }, 502);
    }
  }
};
