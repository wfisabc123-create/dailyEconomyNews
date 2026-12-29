import { json, markets } from '../lib/market-data.js';

export default {
  async fetch(request) {
    try {
      const url = new URL(request.url);
      const force = url.searchParams.get('force') === '1';
      const onlyExtra = url.searchParams.get('only') === '1';
      const extraSymbols = url.searchParams.get('symbols') || '';
      const data = await markets({ extraSymbols, onlyExtra, includeExtras: !onlyExtra, force });
      const cacheCfg = force
        ? { noStore: true }
        : onlyExtra
          ? { maxAge: 10, swr: 15 }
          : { maxAge: 30, swr: 60 };
      return json(data, 200, cacheCfg);
    } catch (error) {
      console.error(error);
      return json({ error: 'Market data is temporarily unavailable.' }, 502);
    }
  }
};
