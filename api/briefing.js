import { json } from '../lib/cache.js';
import { generateBriefing } from '../lib/ai-briefing.js';

export default {
  async fetch(request) {
    try {
      const url = new URL(request.url);
      const force = url.searchParams.get('force') === '1';
      const briefing = await generateBriefing({ force });
      return json(briefing, 200, force ? { noStore: true } : { maxAge: 300, swr: 600 });
    } catch (error) {
      console.error(error);
      return json({ error: 'Briefing is temporarily unavailable.' }, 502);
    }
  }
};
