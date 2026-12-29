import { getCached, json } from './cache.js';

export { json };

export const MACRO_SYMBOLS = [
  '^KS11',
  '^KQ11',
  '^GSPC',
  '^IXIC',
  'KRW=X',
  '^TNX',
  '^VIX',
  'CL=F',
  'GC=F',
  'BTC-USD'
];

const KOREAN_INDICES = { '^KS11': 'KOSPI', '^KQ11': 'KOSDAQ' };
const SYMBOL_RE = /^[A-Za-z0-9.^=\-_]{1,20}$/;

export const NEWS_TOPICS = {
  all: { label: '전체', query: '(경제 OR 증시 OR 금융 OR 금리)' },
  kr: { label: '국내증시', query: '(코스피 OR 코스닥 OR 국내증시 OR 삼성전자 OR 한국은행)' },
  us: { label: '미국증시', query: '(미국증시 OR 나스닥 OR S&P500 OR 연준 OR FOMC OR 엔비디아)' },
  tech: { label: '반도체·AI', query: '(반도체 OR 인공지능 OR HBM OR AI OR 빅테크)' },
  macro: { label: '금리·환율', query: '(기준금리 OR 환율 OR 물가 OR 국채금리 OR 유가)' },
  realestate: { label: '부동산', query: '(부동산 OR 아파트 OR 주택담보대출 OR 전세)' },
  crypto: { label: '코인', query: '(비트코인 OR 이더리움 OR 가상자산 OR 암호화폐)' }
};

async function fetchFast(url, headers = {}, timeout = 6000) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 Economic-Briefing-Dashboard/2.0', ...headers },
    signal: AbortSignal.timeout(timeout),
    cache: 'no-store'
  });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response;
}

function downsample(values, maxPoints = 28) {
  const clean = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (clean.length <= maxPoints) return clean.map((v) => Number(v.toFixed(4)));
  const step = (clean.length - 1) / (maxPoints - 1);
  const sampled = [];
  for (let i = 0; i < maxPoints; i++) {
    sampled.push(Number(clean[Math.round(i * step)].toFixed(4)));
  }
  return sampled;
}

async function fetchYahooQuote(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=5m&_=${Date.now()}`;
  const response = await fetchFast(url, {}, 4500);
  const source = await response.json();
  const result = source?.chart?.result?.[0];
  const meta = result?.meta;
  if (!meta) return null;

  const closes = result?.indicators?.quote?.[0]?.close || [];
  const sparkline = downsample(closes, 28);
  const price = meta.regularMarketPrice ?? sparkline.at(-1) ?? null;
  const prevClose = meta.chartPreviousClose ?? meta.previousClose ?? meta.regularMarketPreviousClose ?? null;

  return {
    symbol,
    shortName: meta.shortName || meta.longName || symbol,
    currency: meta.currency || '',
    regularMarketPrice: price,
    regularMarketPreviousClose: prevClose,
    regularMarketTime: meta.regularMarketTime || Math.floor(Date.now() / 1000),
    exchangeTimezoneName: meta.exchangeTimezoneName || '',
    marketState: meta.marketState || '',
    sparkline
  };
}

async function fetchNaverIndex(symbol, indexName, existingQuote) {
  try {
    const response = await fetchFast(
      `https://m.stock.naver.com/api/index/${indexName}/price?pageSize=1&page=1`,
      { Referer: 'https://m.stock.naver.com/' },
      3000
    );
    const latest = (await response.json())?.[0];
    if (!latest) return existingQuote;
    const toNum = (v) => Number(String(v).replace(/,/g, ''));
    const price = toNum(latest.closePrice);
    const change = toNum(latest.compareToPreviousClosePrice);
    if (!Number.isFinite(price) || !Number.isFinite(change)) return existingQuote;

    const sparkline = existingQuote?.sparkline?.length ? [...existingQuote.sparkline] : [];
    if (sparkline.length && Math.abs(sparkline.at(-1) - price) > 0.001) {
      sparkline[sparkline.length - 1] = price;
    }

    return {
      ...(existingQuote || {}),
      symbol,
      regularMarketPrice: price,
      regularMarketPreviousClose: Number((price - change).toFixed(2)),
      regularMarketTime: Math.floor(Date.now() / 1000),
      exchangeTimezoneName: 'Asia/Seoul',
      source: 'Naver Finance',
      marketState: latest.marketStatus === 'CLOSE' ? '장마감' : '장중',
      sparkline
    };
  } catch (error) {
    console.warn(`${indexName} intraday source unavailable: ${error.message}`);
    return existingQuote;
  }
}

async function fetchExtras(quotes) {
  const extras = { kimchiPremium: null, btcKrw: null, fearGreed: null };

  const [upbitRes, fngRes] = await Promise.allSettled([
    fetchFast('https://api.upbit.com/v1/ticker?markets=KRW-BTC', {}, 3000).then((r) => r.json()),
    fetchFast('https://api.alternative.me/fng/?limit=1', {}, 3000).then((r) => r.json())
  ]);

  if (upbitRes.status === 'fulfilled') {
    const btcKrw = Number(upbitRes.value?.[0]?.trade_price);
    const btcUsd = quotes['BTC-USD']?.regularMarketPrice;
    const usdKrw = quotes['KRW=X']?.regularMarketPrice;
    if (Number.isFinite(btcKrw)) {
      extras.btcKrw = btcKrw;
      if (Number.isFinite(btcUsd) && Number.isFinite(usdKrw) && btcUsd > 0 && usdKrw > 0) {
        const globalKrw = btcUsd * usdKrw;
        extras.kimchiPremium = Number((((btcKrw - globalKrw) / globalKrw) * 100).toFixed(2));
      }
    }
  }

  if (fngRes.status === 'fulfilled') {
    const item = fngRes.value?.data?.[0];
    const value = Number(item?.value);
    if (Number.isFinite(value)) {
      const labelMap = {
        'Extreme Fear': '극단적 공포',
        Fear: '공포',
        Neutral: '중립',
        Greed: '탐욕',
        'Extreme Greed': '극단적 탐욕'
      };
      extras.fearGreed = {
        value,
        classification: item.value_classification || '',
        labelKo: labelMap[item.value_classification] || item.value_classification || '중립'
      };
    }
  }

  return extras;
}

export function sanitizeSymbols(rawSymbols = []) {
  const list = Array.isArray(rawSymbols)
    ? rawSymbols
    : String(rawSymbols || '').split(',');
  const cleaned = [];
  const seen = new Set();
  for (const item of list) {
    const sym = String(item || '').trim().toUpperCase();
    if (!sym || !SYMBOL_RE.test(sym) || seen.has(sym)) continue;
    seen.add(sym);
    cleaned.push(sym);
    if (cleaned.length >= 25) break;
  }
  return cleaned;
}

async function fetchNaverStock(symbol, existingQuote) {
  const match = symbol.match(/^(\d{6})\.(KS|KQ)$/);
  if (!match) return existingQuote;
  const code = match[1];
  try {
    const response = await fetchFast(
      `https://m.stock.naver.com/api/stock/${code}/basic`,
      { Referer: 'https://m.stock.naver.com/' },
      3000
    );
    const data = await response.json();
    const toNum = (v) => Number(String(v ?? '').replace(/,/g, ''));
    const price = toNum(data?.closePrice);
    const rawDiff = toNum(data?.compareToPreviousClosePrice);
    if (!Number.isFinite(price)) return existingQuote;

    const dirName = String(data?.compareToPreviousPrice?.name || '').toUpperCase();
    const dirCode = String(data?.compareToPreviousPrice?.code || '');
    let signedDiff = Number.isFinite(rawDiff) ? Math.abs(rawDiff) : 0;
    if (dirName === 'FALLING' || dirName === 'LOWER_LIMIT' || dirCode === '4' || dirCode === '5') {
      signedDiff = -signedDiff;
    } else if (dirName === 'UNCHANGED' || dirCode === '3') {
      signedDiff = 0;
    }

    const prevClose = Number.isFinite(signedDiff) ? price - signedDiff : existingQuote?.regularMarketPreviousClose;
    const sparkline = existingQuote?.sparkline?.length ? [...existingQuote.sparkline] : [];
    if (sparkline.length && Math.abs(sparkline.at(-1) - price) > 0.001) {
      sparkline[sparkline.length - 1] = price;
    }

    const stateMap = { OPEN: '장중', CLOSE: '장마감', PREOPEN: '장전', AFTERCLOSE: '시간외' };
    return {
      ...(existingQuote || {}),
      symbol,
      shortName: data.stockName || existingQuote?.shortName || symbol,
      currency: 'KRW',
      regularMarketPrice: price,
      regularMarketPreviousClose: prevClose,
      regularMarketTime: Math.floor(Date.now() / 1000),
      exchangeTimezoneName: 'Asia/Seoul',
      source: 'Naver Finance',
      marketState: stateMap[data.marketStatus] || (data.marketStatus === 'CLOSE' ? '장마감' : '장중'),
      sparkline
    };
  } catch (error) {
    console.warn(`${symbol} Naver stock source unavailable: ${error.message}`);
    return existingQuote;
  }
}

export async function markets({ extraSymbols = [], onlyExtra = false, includeExtras = true, force = false } = {}) {
  const custom = sanitizeSymbols(extraSymbols);
  const allSymbols = onlyExtra ? custom : [...new Set([...MACRO_SYMBOLS, ...custom])];
  if (!allSymbols.length) return { quotes: {}, extras: null, updatedAt: Date.now() };

  const withExtras = !onlyExtra && includeExtras;
  const ttlMs = onlyExtra ? 10_000 : 30_000;
  const cacheKey = `markets:${onlyExtra ? 'only:' : ''}${allSymbols.join(',')}:${withExtras ? '1' : '0'}`;

  const { data } = await getCached(
    cacheKey,
    ttlMs,
    async () => {
      const settled = await Promise.allSettled(
        allSymbols.map(async (symbol) => [symbol, await fetchYahooQuote(symbol)])
      );
      const quotes = Object.fromEntries(
        settled
          .filter((item) => item.status === 'fulfilled' && item.value[1])
          .map((item) => item.value)
      );

      await Promise.all([
        ...Object.entries(KOREAN_INDICES).map(async ([symbol, indexName]) => {
          if (!allSymbols.includes(symbol)) return;
          const updated = await fetchNaverIndex(symbol, indexName, quotes[symbol]);
          if (updated) quotes[symbol] = updated;
        }),
        ...allSymbols
          .filter((symbol) => /^\d{6}\.(KS|KQ)$/.test(symbol))
          .map(async (symbol) => {
            const updated = await fetchNaverStock(symbol, quotes[symbol]);
            if (updated) quotes[symbol] = updated;
          })
      ]);

      const extras = withExtras ? await fetchExtras(quotes) : null;
      return { quotes, extras, updatedAt: Date.now() };
    },
    { force }
  );

  return data;
}

const CRYPTO_ALIASES = [
  { symbol: 'BTC-USD', name: '비트코인 (Bitcoin)', exchange: '가상자산', keywords: ['비트코인', 'btc', 'bitcoin'] },
  { symbol: 'ETH-USD', name: '이더리움 (Ethereum)', exchange: '가상자산', keywords: ['이더리움', 'eth', 'ethereum'] },
  { symbol: 'SOL-USD', name: '솔라나 (Solana)', exchange: '가상자산', keywords: ['솔라나', 'sol', 'solana'] },
  { symbol: 'XRP-USD', name: '리플 (XRP)', exchange: '가상자산', keywords: ['리플', 'xrp', 'ripple'] },
  { symbol: 'DOGE-USD', name: '도지코인 (Dogecoin)', exchange: '가상자산', keywords: ['도지', '도지코인', 'doge', 'dogecoin'] },
  { symbol: 'ADA-USD', name: '에이다 (Cardano)', exchange: '가상자산', keywords: ['에이다', '카르다노', 'ada', 'cardano'] },
  { symbol: 'AVAX-USD', name: '아발란체 (Avalanche)', exchange: '가상자산', keywords: ['아발란체', 'avax'] },
  { symbol: 'BNB-USD', name: '바이낸스코인 (BNB)', exchange: '가상자산', keywords: ['바이낸스', 'bnb'] }
];

function mapNaverToYahoo(item) {
  const code = String(item?.code || '').trim();
  if (!code) return null;
  const nation = item.nationCode || '';
  const typeCode = String(item.typeCode || '').toUpperCase();
  const typeName = item.typeName || typeCode || nation;

  if (nation === 'KOR') {
    const suffix = typeCode === 'KOSDAQ' ? '.KQ' : '.KS';
    return {
      symbol: `${code}${suffix}`,
      name: item.name || code,
      exchange: typeName || (suffix === '.KQ' ? '코스닥' : '코스피')
    };
  }
  if (nation === 'USA') {
    return {
      symbol: code.replace(/\./g, '-').toUpperCase(),
      name: item.name || code,
      exchange: typeCode || '미국'
    };
  }
  if (nation === 'JPN') {
    return {
      symbol: `${code}.T`,
      name: item.name || code,
      exchange: '도쿄'
    };
  }
  if (nation === 'HKG') {
    const padded = /^\d+$/.test(code) ? code.padStart(4, '0') : code;
    return {
      symbol: `${padded}.HK`,
      name: item.name || code,
      exchange: '홍콩'
    };
  }
  return null;
}

export async function searchSymbols(rawQuery = '') {
  const q = String(rawQuery || '').trim().slice(0, 40);
  if (!q) return [];

  const cacheKey = `symbol-search:${q.toLowerCase()}`;
  const { data } = await getCached(
    cacheKey,
    300_000, // 5 minutes
    async () => {
      const lower = q.toLowerCase();
      const results = [];
      const seen = new Set();

      const pushUnique = (entry) => {
        if (!entry?.symbol || seen.has(entry.symbol)) return;
        if (!SYMBOL_RE.test(entry.symbol)) return;
        seen.add(entry.symbol);
        results.push(entry);
      };

      // 1. Instant Korean/English crypto aliases
      for (const c of CRYPTO_ALIASES) {
        if (c.keywords.some((k) => k.includes(lower) || lower.includes(k))) {
          pushUnique({ symbol: c.symbol, name: c.name, exchange: c.exchange });
        }
      }

      // 2. Parallel Naver Stock Autocomplete + Yahoo Finance Search
      const hasKorean = /[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(q);
      const tasks = [
        fetchFast(
          `https://ac.stock.naver.com/ac?q=${encodeURIComponent(q)}&target=stock`,
          { Referer: 'https://m.stock.naver.com/' },
          3500
        )
          .then((r) => r.json())
          .catch(() => ({ items: [] })),
        !hasKorean
          ? fetchFast(
              `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=10&newsCount=0`,
              {},
              3500
            )
              .then((r) => r.json())
              .catch(() => ({ quotes: [] }))
          : Promise.resolve({ quotes: [] })
      ];

      const [naverData, yahooData] = await Promise.all(tasks);

      for (const item of naverData?.items || []) {
        const mapped = mapNaverToYahoo(item);
        if (mapped) pushUnique(mapped);
      }

      const allowedTypes = new Set(['EQUITY', 'ETF', 'CRYPTOCURRENCY', 'INDEX', 'MUTUALFUND']);
      const exchangeKo = {
        NMS: 'NASDAQ',
        NGM: 'NASDAQ',
        NCM: 'NASDAQ',
        NYQ: 'NYSE',
        ASE: 'AMEX',
        PCX: 'NYSE Arca',
        KSC: '코스피',
        KOE: '코스닥',
        CCC: '가상자산'
      };

      for (const quote of yahooData?.quotes || []) {
        if (!quote?.symbol || !allowedTypes.has(quote.quoteType)) continue;
        pushUnique({
          symbol: String(quote.symbol).toUpperCase(),
          name: quote.shortname || quote.longname || quote.symbol,
          exchange: exchangeKo[quote.exchange] || quote.exchDisp || quote.exchange || quote.quoteType
        });
      }

      return results.slice(0, 10);
    }
  );

  return data;
}

async function translateToKorean(value) {
  if (!value || /[\uac00-\ud7a3]/.test(value)) return value;
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=ko&dt=t&q=${encodeURIComponent(value)}`;
    const response = await fetchFast(url, {}, 3000);
    const result = await response.json();
    return result?.[0]?.map((part) => part[0]).join('') || value;
  } catch {
    return value;
  }
}

function decodeHtmlEntities(text = '') {
  return text
    .replace(/<!\[CDATA\[|\]\]>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleTokens(title = '') {
  const normalized = title
    .toLowerCase()
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9가-힣\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = normalized.split(' ').filter((w) => w.length >= 2);
  return new Set(words);
}

function isSimilarTitle(a, b) {
  const setA = titleTokens(a);
  const setB = titleTokens(b);
  if (!setA.size || !setB.size) return false;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  const jaccard = union > 0 ? intersection / union : 0;
  const overlapMin = intersection / Math.min(setA.size, setB.size);
  return jaccard >= 0.55 || overlapMin >= 0.72;
}

function deduplicateArticles(articles) {
  const unique = [];
  for (const article of articles) {
    if (unique.some((existing) => isSimilarTitle(existing.title, article.title))) {
      continue;
    }
    unique.push(article);
  }
  return unique;
}

function parseRssItems(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)]
    .map((match) => {
      const item = match[1];
      const tagValue = (tag) => {
        const m = item.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
        return decodeHtmlEntities(m?.[1] || '');
      };
      const rawTitle = tagValue('title');
      const sourceTag = tagValue('source');
      const parts = rawTitle.split(' - ');
      const title = parts.length > 1 ? parts.slice(0, -1).join(' - ').trim() : rawTitle;
      const domain = sourceTag || (parts.length > 1 ? parts.at(-1).trim() : 'Google News');

      // Extract clean summary only if it contains meaningful additional text beyond the headline
      const rawDesc = tagValue('description');
      let summary = '';
      if (rawDesc) {
        const cleanedDesc = rawDesc.replace(title, '').replace(domain, '').replace(/^[\s\-·|:]+/, '').trim();
        if (cleanedDesc.length >= 24 && !isSimilarTitle(title, cleanedDesc)) {
          summary = cleanedDesc.slice(0, 140);
        }
      }

      return {
        title,
        domain,
        seendate: tagValue('pubDate'),
        url: tagValue('link'),
        summary
      };
    })
    .filter((article) => article.title && article.url);
}

export async function news(options = {}, legacyTranslate = false) {
  // Support both news('(query)', translate) and news({ topic, query, translate, force, limit })
  let rssQuery;
  let translate = false;
  let force = false;
  let limit = 12;

  if (typeof options === 'string') {
    rssQuery = options;
    translate = Boolean(legacyTranslate);
  } else {
    const topicKey = options.topic && NEWS_TOPICS[options.topic] ? options.topic : 'all';
    const customQuery = String(options.query || '').trim().slice(0, 80);
    rssQuery = customQuery || NEWS_TOPICS[topicKey].query;
    translate = Boolean(options.translate);
    force = Boolean(options.force);
    limit = Math.min(20, Math.max(4, Number(options.limit) || 12));
  }

  const cacheKey = `news:${rssQuery}:${translate ? '1' : '0'}`;
  const { data } = await getCached(
    cacheKey,
    300_000, // 5 minutes
    async () => {
      const freshQuery = rssQuery.includes('when:') ? rssQuery : `${rssQuery} when:2d`;
      let articles = [];

      try {
        const url = `https://news.google.com/rss/search?q=${encodeURIComponent(freshQuery)}&hl=ko&gl=KR&ceid=KR:ko&_=${Date.now()}`;
        const response = await fetchFast(url, {}, 6500);
        articles = parseRssItems(await response.text());
      } catch (error) {
        console.warn(`Fresh news query failed: ${error.message}`);
      }

      if (articles.length < 4) {
        try {
          const fallbackUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(rssQuery)}&hl=ko&gl=KR&ceid=KR:ko&_=${Date.now()}`;
          const response = await fetchFast(fallbackUrl, {}, 6500);
          articles = parseRssItems(await response.text());
        } catch (error) {
          console.warn(`Fallback news query failed: ${error.message}`);
        }
      }

      articles.sort((a, b) => new Date(b.seendate) - new Date(a.seendate));
      const deduped = deduplicateArticles(articles).slice(0, 20);

      if (!translate) return deduped;
      return Promise.all(
        deduped.map(async (article) => ({
          ...article,
          title: await translateToKorean(article.title),
          summary: article.summary ? await translateToKorean(article.summary) : ''
        }))
      );
    },
    { force }
  );

  return data.slice(0, limit);
}

const EVENT_TRANSLATIONS = {
  'Federal Funds Rate': '미국 기준금리 결정 (FOMC)',
  'FOMC Economic Projections': 'FOMC 경제전망 및 점도표',
  'FOMC Statement': 'FOMC 통화정책 성명서',
  'FOMC Press Conference': 'FOMC 기자회견',
  'FOMC Meeting Minutes': 'FOMC 의사록 공개',
  'Core Retail Sales m/m': '근원 소매판매 (전월대비)',
  'Retail Sales m/m': '소매판매 (전월대비)',
  'CPI y/y': '소비자물가지수 (전년대비)',
  'CPI m/m': '소비자물가지수 (전월대비)',
  'Core CPI m/m': '근원 소비자물가지수 (전월대비)',
  'Core CPI y/y': '근원 소비자물가지수 (전년대비)',
  'PPI m/m': '생산자물가지수 (전월대비)',
  'Core PPI m/m': '근원 생산자물가지수 (전월대비)',
  'Median CPI y/y': '중간값 소비자물가지수',
  'Trimmed CPI y/y': '절사평균 소비자물가지수',
  'Common CPI y/y': '공통 소비자물가지수',
  'Non-Farm Employment Change': '비농업 고용지수 (NFP)',
  'ADP Non-Farm Employment Change': 'ADP 민간 고용변화',
  'JOLTS Job Openings': 'JOLTS 구인이직 보고서',
  'Unemployment Rate': '실업률',
  'Unemployment Claims': '신규 실업수당 청구건수',
  'Claimant Count Change': '실업수당 청구건수 변화',
  'Average Hourly Earnings m/m': '시간당 평균 임금 (전월대비)',
  'Average Earnings Index 3m/y': '평균 임금 지수',
  'Advance GDP q/q': 'GDP 성장률 속보치',
  'Final GDP q/q': 'GDP 성장률 확정치',
  'Prelim GDP q/q': 'GDP 성장률 잠정치',
  'ECB Interest Rate': '유럽중앙은행(ECB) 기준금리 결정',
  'Main Refinancing Rate': '유럽중앙은행(ECB) 기준금리 결정',
  'ECB Press Conference': 'ECB 통화정책 기자회견',
  'ECB President Lagarde Speaks': '라가르드 ECB 총재 연설',
  'BOJ Policy Rate': '일본은행(BOJ) 정책금리 결정',
  'BOJ Press Conference': '일본은행 총재 기자회견',
  'Treasury Sec Bessent Speaks': '베센트 미국 재무장관 연설',
  'Fed Chair Powell Speaks': '제롬 파월 연준 의장 연설',
  'Crude Oil Inventories': '미국 주간 원유 재고',
  'ISM Manufacturing PMI': 'ISM 제조업 구매관리자지수',
  'ISM Services PMI': 'ISM 서비스업 구매관리자지수',
  'Flash Manufacturing PMI': '제조업 PMI 속보치',
  'Flash Services PMI': '서비스업 PMI 속보치',
  'Core PCE Price Index m/m': '근원 개인소비지출(PCE) 물가지수',
  'CB Consumer Confidence': '컨퍼런스보드 소비자신뢰지수',
  'Prelim UoM Consumer Sentiment': '미시간대 소비자심리지수 잠정치',
  'Durable Goods Orders m/m': '내구재 주문 (전월대비)',
  'Core Durable Goods Orders m/m': '근원 내구재 주문 (전월대비)',
  'Pending Home Sales m/m': '잠정주택판매 (전월대비)',
  'Existing Home Sales': '기존주택판매',
  'New Home Sales': '신규주택판매'
};

const COUNTRY_MAP = {
  USD: '미국',
  EUR: '유로존',
  GBP: '영국',
  JPY: '일본',
  CNY: '중국',
  CAD: '캐나다',
  AUD: '호주',
  KRW: '한국',
  NZD: '뉴질랜드',
  CHF: '스위스'
};

function getEventSource(rawTitle = '', countryCode = '') {
  const lower = rawTitle.toLowerCase();

  if (countryCode === 'KRW' || countryCode === '한국') {
    if (lower.includes('금통위') || lower.includes('한국은행') || lower.includes('기준금리')) {
      return { sourceName: '한국은행 (BOK)', sourceUrl: 'https://www.bok.or.kr/portal/bbs/B0000216/list.do?menuNo=200788' };
    }
    if (lower.includes('경제관계장관') || lower.includes('기획재정부')) {
      return { sourceName: '기획재정부', sourceUrl: 'https://www.moef.go.kr' };
    }
    return { sourceName: '통계청', sourceUrl: 'https://kostat.go.kr' };
  }

  if (lower.includes('fomc') || lower.includes('federal funds') || lower.includes('fed chair') || lower.includes('powell') || lower.includes('beige book')) {
    return { sourceName: '연방준비제도 (Fed)', sourceUrl: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm' };
  }

  if (countryCode === 'USD' && (lower.includes('cpi') || lower.includes('ppi') || lower.includes('employment') || lower.includes('unemployment rate') || lower.includes('payroll') || lower.includes('jolts'))) {
    return { sourceName: '미국 노동통계국 (BLS)', sourceUrl: 'https://www.bls.gov/schedule/news_release/' };
  }

  if (countryCode === 'USD' && (lower.includes('retail sales') || lower.includes('gdp') || lower.includes('trade balance') || lower.includes('durable') || lower.includes('home sales'))) {
    return { sourceName: '미국 상무부 센서스국', sourceUrl: 'https://www.census.gov/economic-indicators/calendar-listview.html' };
  }

  if (countryCode === 'USD' && lower.includes('unemployment claims')) {
    return { sourceName: '미국 노동부 (DOL)', sourceUrl: 'https://www.dol.gov/ui/data.pdf' };
  }

  if (countryCode === 'USD' && (lower.includes('treasury') || lower.includes('bessent') || lower.includes('yellen'))) {
    return { sourceName: '미국 재무부', sourceUrl: 'https://home.treasury.gov/news/press-releases' };
  }

  if (countryCode === 'USD' && (lower.includes('oil') || lower.includes('crude') || lower.includes('petroleum'))) {
    return { sourceName: '미국 에너지정보청 (EIA)', sourceUrl: 'https://www.eia.gov/petroleum/supply/weekly/' };
  }

  if (countryCode === 'USD' && lower.includes('ism')) {
    return { sourceName: '공급관리협회 (ISM)', sourceUrl: 'https://www.ismworld.org/' };
  }

  if (countryCode === 'EUR' || lower.includes('ecb') || lower.includes('lagarde')) {
    return { sourceName: '유럽중앙은행 (ECB)', sourceUrl: 'https://www.ecb.europa.eu/press/calendars/mgc/html/index.en.html' };
  }

  if (countryCode === 'GBP') {
    if (lower.includes('bank of england') || lower.includes('boe') || lower.includes('monetary policy')) {
      return { sourceName: '영국 중앙은행 (BoE)', sourceUrl: 'https://www.bankofengland.co.uk/monetary-policy' };
    }
    return { sourceName: '영국 통계청 (ONS)', sourceUrl: 'https://www.ons.gov.uk/releasecalendar' };
  }

  if (countryCode === 'JPY' || lower.includes('boj')) {
    return { sourceName: '일본은행 (BOJ)', sourceUrl: 'https://www.boj.or.jp/en/mopo/index.htm' };
  }

  if (countryCode === 'CNY') {
    return { sourceName: '중국 국가통계국 (NBS)', sourceUrl: 'https://www.stats.gov.cn/english/' };
  }

  if (countryCode === 'CAD') {
    if (lower.includes('boc') || lower.includes('bank of canada')) {
      return { sourceName: '캐나다 중앙은행 (BoC)', sourceUrl: 'https://www.bankofcanada.ca' };
    }
    return { sourceName: '캐나다 통계청 (StatCan)', sourceUrl: 'https://www.statcan.gc.ca' };
  }

  if (countryCode === 'AUD') {
    return { sourceName: '호주 중앙은행 (RBA)', sourceUrl: 'https://www.rba.gov.au' };
  }

  const countryLabels = { USD: '미국 발표처', EUR: '유로존 통계국', GBP: '영국 발표처', JPY: '일본 통계국', CAD: '캐나다 발표처', AUD: '호주 통계국' };
  return {
    sourceName: countryLabels[countryCode] || `${countryCode} 공식처`,
    sourceUrl: `https://www.google.com/search?q=${encodeURIComponent(`${countryCode} ${rawTitle} official release calendar`)}`
  };
}

function getKoreanSupplementalEvents() {
  const kstNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul' }));
  const year = kstNow.getFullYear();
  const month = kstNow.getMonth();
  const date = kstNow.getDate();

  // Add helpful Korean recurring market milestones around the current week if not present in ForexFactory
  const items = [];
  const nextMonthStart = new Date(year, month + 1, 1);
  const daysToMonthStart = Math.round((nextMonthStart - new Date(year, month, date)) / 86400000);

  if (daysToMonthStart >= 0 && daysToMonthStart <= 6) {
    const target = new Date(Date.UTC(nextMonthStart.getFullYear(), nextMonthStart.getMonth(), 1, 0, 0)); // 09:00 KST
    items.push({
      target,
      time: '09:00',
      raw: '한국 수출입 동향',
      title: '월간 수출입 동향 발표 (산업부)',
      impact: 'High',
      desc: '반도체·자동차 등 주요 품목 월간 수출 실적',
      sourceName: '산업통상자원부',
      sourceUrl: 'https://www.motie.go.kr'
    });
  }

  const secondDay = new Date(year, month, 2);
  const daysToCpi = Math.round((secondDay - new Date(year, month, date)) / 86400000);
  if (daysToCpi >= 0 && daysToCpi <= 6) {
    const target = new Date(Date.UTC(year, month, 2, -1, 0)); // 08:00 KST
    items.push({
      target,
      time: '08:00',
      raw: '한국 소비자물가동향',
      title: '한국 소비자물가동향 (CPI)',
      impact: 'High',
      desc: '통계청 월간 물가 지표 발표',
      sourceName: '통계청',
      sourceUrl: 'https://kostat.go.kr'
    });
  }

  const todayKstString = kstNow.toDateString();
  const tomorrowKstString = new Date(kstNow.getTime() + 86400000).toDateString();

  return items.map((item) => {
    const kstDate = new Date(item.target.toLocaleString('en-US', { timeZone: 'Asia/Seoul' }));
    return {
      timestamp: item.target.getTime(),
      dateLabel: new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', weekday: 'short' }).format(item.target),
      timeLabel: item.time,
      isToday: kstDate.toDateString() === todayKstString,
      isTomorrow: kstDate.toDateString() === tomorrowKstString,
      country: '한국',
      countryCode: 'KRW',
      title: `[한국] ${item.title}`,
      impact: item.impact,
      actual: '',
      forecast: '',
      previous: '',
      desc: item.desc,
      sourceName: item.sourceName,
      sourceUrl: item.sourceUrl
    };
  });
}

function getDynamicFallbackEvents() {
  const kstNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul' }));
  const year = kstNow.getFullYear();
  const month = kstNow.getMonth();
  const date = kstNow.getDate();

  const standardEvents = [
    { dayOffset: 0, hour: 8, min: 30, country: '한국', countryCode: 'KRW', raw: '경제관계장관회의', title: '경제관계장관회의 / 물가 민생 점검', impact: 'Medium', desc: '물가·민생 관련 부처 일정' },
    { dayOffset: 0, hour: 22, min: 30, country: '미국', countryCode: 'USD', raw: 'Retail Sales m/m', title: '미국 주요 경제지표 발표', impact: 'High', desc: '고용·물가·소비 지표 발표' },
    { dayOffset: 1, hour: 10, min: 0, country: '한국', countryCode: 'KRW', raw: '한국은행 금통위', title: '한국은행 금융통화위원회 및 금융시장 동향', impact: 'High', desc: '통화정책 방향 및 시장 유동성 점검' },
    { dayOffset: 1, hour: 22, min: 30, country: '미국', countryCode: 'USD', raw: 'Unemployment Claims', title: '미국 신규 실업수당 청구건수', impact: 'Medium', desc: '주간 고용 지표' },
    { dayOffset: 2, hour: 4, min: 0, country: '미국', countryCode: 'USD', raw: 'Federal Funds Rate', title: 'FOMC 통화정책 및 글로벌 중앙은행 동향', impact: 'High', desc: '글로벌 금리 및 유동성 방향성' }
  ];

  return standardEvents.map((item) => {
    const targetUtc = new Date(Date.UTC(year, month, date + item.dayOffset, item.hour - 9, item.min));
    const dateLabel = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', weekday: 'short' }).format(targetUtc);
    const timeLabel = `${String(item.hour).padStart(2, '0')}:${String(item.min).padStart(2, '0')}`;
    const { sourceName, sourceUrl } = getEventSource(item.raw, item.countryCode);
    return {
      timestamp: targetUtc.getTime(),
      dateLabel,
      timeLabel,
      isToday: item.dayOffset === 0,
      isTomorrow: item.dayOffset === 1,
      country: item.country,
      countryCode: item.countryCode,
      title: `[${item.country}] ${item.title}`,
      impact: item.impact,
      actual: '',
      forecast: '',
      previous: '',
      desc: item.desc,
      sourceName,
      sourceUrl
    };
  });
}

export async function events({ force = false } = {}) {
  const { data } = await getCached(
    'events:thisweek',
    1_800_000, // 30 minutes
    async () => {
      try {
        const response = await fetchFast('https://nfs.faireconomy.media/ff_calendar_thisweek.json', {}, 4500);
        const items = await response.json();
        if (!Array.isArray(items) || items.length === 0) throw new Error('No calendar events');

        const kstNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul' }));
        const todayKstString = kstNow.toDateString();
        const tomorrowKstString = new Date(kstNow.getTime() + 86400000).toDateString();

        const filtered = items.filter((x) => x.impact === 'High' || x.impact === 'Medium');
        const mapped = filtered.map((item) => {
          const d = new Date(item.date);
          const kstDate = new Date(d.toLocaleString('en-US', { timeZone: 'Asia/Seoul' }));
          const dateLabel = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', weekday: 'short' }).format(d);
          const timeLabel = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
          const isToday = kstDate.toDateString() === todayKstString;
          const isTomorrow = kstDate.toDateString() === tomorrowKstString;
          const countryName = COUNTRY_MAP[item.country] || item.country;
          const titleKo = EVENT_TRANSLATIONS[item.title] || item.title;
          const { sourceName, sourceUrl } = getEventSource(item.title, item.country);

          const stats = [];
          if (item.actual) stats.push(`실제: ${item.actual}`);
          if (item.forecast) stats.push(`예상: ${item.forecast}`);
          if (item.previous) stats.push(`이전: ${item.previous}`);

          return {
            timestamp: d.getTime(),
            dateLabel,
            timeLabel,
            isToday,
            isTomorrow,
            country: countryName,
            countryCode: item.country,
            title: `[${countryName}] ${titleKo}`,
            impact: item.impact,
            actual: item.actual || '',
            forecast: item.forecast || '',
            previous: item.previous || '',
            desc: stats.length ? stats.join(' · ') : `${countryName} 주요 경제 일정`,
            sourceName,
            sourceUrl
          };
        });

        const merged = [...mapped, ...getKoreanSupplementalEvents()].sort((a, b) => a.timestamp - b.timestamp);
        const upcoming = merged.filter((x) => x.isToday || x.timestamp >= Date.now() - 3600000 * 12);
        return upcoming.length >= 3 ? upcoming.slice(0, 20) : merged.slice(-15);
      } catch (error) {
        console.warn('Live calendar unavailable, using dynamic date fallback:', error.message);
        return getDynamicFallbackEvents();
      }
    },
    { force }
  );

  return data;
}
