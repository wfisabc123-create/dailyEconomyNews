import { json, markets } from '../lib/market-data.js';

export default {
  async fetch(request) {
    try {
      const url = new URL(request.url);
      const force = url.searchParams.get('force') === '1';
      const extraSymbols = url.searchParams.get('symbols') || '';
      const data = await markets({ extraSymbols, includeExtras: true, force });
      return json(data, 200, force ? { noStore: true } : { maxAge: 30, swr: 60 });
    } catch (error) {
      console.error(error);
      return json({ error: 'Market data is temporarily unavailable.' }, 502);
    }
  }
};
