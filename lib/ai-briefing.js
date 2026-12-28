import { getCached } from './cache.js';
import { markets, news, events } from './market-data.js';

function pctChange(quote) {
  const p = quote?.regularMarketPrice;
  const prev = quote?.regularMarketPreviousClose;
  if (!Number.isFinite(p) || !Number.isFinite(prev) || !prev) return null;
  return ((p - prev) / prev) * 100;
}

function fmtSigned(pct) {
  if (!Number.isFinite(pct)) return '변동 없음';
  return `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`;
}

const KEYWORD_CANDIDATES = [
  '금리', '환율', '코스피', '코스닥', '나스닥', '반도체', 'AI', '엔비디아',
  '삼성전자', '연준', 'FOMC', '물가', 'CPI', '유가', '비트코인', '국채',
  '부동산', '수출', '관세', '고용', '실적', '달러'
];

function extractKeywords(articles = [], maxCount = 5) {
  const corpus = articles.map((a) => a.title).join(' ');
  const scored = KEYWORD_CANDIDATES
    .map((kw) => {
      const re = new RegExp(kw, 'gi');
      const matches = corpus.match(re);
      return { kw, count: matches ? matches.length : 0 };
    })
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, maxCount)
    .map((item) => item.kw);

  return scored.length ? scored : ['금리', '환율', '증시', '반도체'];
}

function buildRuleBasedBriefing({ quotes, extras, articles, calendarEvents }) {
  const kospi = pctChange(quotes['^KS11']);
  const kosdaq = pctChange(quotes['^KQ11']);
  const sp500 = pctChange(quotes['^GSPC']);
  const nasdaq = pctChange(quotes['^IXIC']);
  const usdkrw = quotes['KRW=X']?.regularMarketPrice;
  const usdkrwPct = pctChange(quotes['KRW=X']);
  const vix = quotes['^VIX']?.regularMarketPrice;
  const tnx = quotes['^TNX']?.regularMarketPrice;
  const btcPct = pctChange(quotes['BTC-USD']);

  // Score overall risk sentiment from equity moves + VIX
  const equityMoves = [kospi, kosdaq, sp500, nasdaq].filter(Number.isFinite);
  const avgMove = equityMoves.length
    ? equityMoves.reduce((acc, v) => acc + v, 0) / equityMoves.length
    : 0;

  let score = 50 + Math.round(avgMove * 12);
  if (Number.isFinite(vix)) {
    if (vix >= 25) score -= 14;
    else if (vix >= 20) score -= 7;
    else if (vix <= 14) score += 8;
  }
  score = Math.max(10, Math.min(92, score));

  let sentimentLabel = '중립';
  let sentimentTone = 'neutral';
  if (score >= 65) {
    sentimentLabel = '강세';
    sentimentTone = 'bullish';
  } else if (score <= 35) {
    sentimentLabel = '경계';
    sentimentTone = 'bearish';
  } else if (score < 46) {
    sentimentLabel = '관망';
    sentimentTone = 'cautious';
  }

  // Build headline
  const krDesc = Number.isFinite(kospi)
    ? `코스피 ${fmtSigned(kospi)}`
    : '국내 증시 혼조';
  const usDesc = Number.isFinite(nasdaq)
    ? `나스닥 ${fmtSigned(nasdaq)}`
    : Number.isFinite(sp500)
      ? `S&P500 ${fmtSigned(sp500)}`
      : '미국 증시 보합권';
  const fxDesc = Number.isFinite(usdkrw)
    ? `원/달러 ${usdkrw.toFixed(1)}원`
    : '외환시장 관망세';

  const headline = `${krDesc} · ${usDesc}, ${fxDesc} — 글로벌 시장은 '${sentimentLabel}' 흐름을 보이고 있습니다.`;

  // Build 3 concise bullets
  const bullets = [];

  // Bullet 1: Equities + Macro rates/FX
  const ratePart = Number.isFinite(tnx) ? `미 10년물 국채금리 ${tnx.toFixed(2)}%` : '';
  const vixPart = Number.isFinite(vix) ? `VIX ${vix.toFixed(1)}` : '';
  const fxPart = Number.isFinite(usdkrw) ? `원/달러 ${usdkrw.toFixed(2)}원(${fmtSigned(usdkrwPct)})` : '';
  const macroJoined = [fxPart, ratePart, vixPart].filter(Boolean).join(', ');
  bullets.push(
    `증시·거시 동향: 국내(코스피 ${fmtSigned(kospi)}, 코스닥 ${fmtSigned(kosdaq)})와 미국(S&P500 ${fmtSigned(sp500)}, 나스닥 ${fmtSigned(nasdaq)}) 흐름 속 ${macroJoined || '주요 거시 지표 변동성'}을 주시하고 있습니다.`
  );

  // Bullet 2: Crypto / commodities or top news
  const topNews = articles.slice(0, 2).map((a) => `「${a.title}」`).join(' · ');
  if (topNews) {
    bullets.push(`핵심 뉴스 포커스: ${topNews} 등이 오늘 시장의 주요 화두로 부각되고 있습니다.`);
  } else if (Number.isFinite(btcPct)) {
    const kimpText = Number.isFinite(extras?.kimchiPremium) ? ` (김치프리미엄 ${fmtSigned(extras.kimchiPremium)})` : '';
    bullets.push(`디지털 자산: 비트코인은 ${fmtSigned(btcPct)} 변동 중입니다${kimpText}.`);
  }

  // Bullet 3: Calendar watchpoint
  const todayHigh = calendarEvents.find((e) => e.isToday && e.impact === 'High');
  const nextEvent = todayHigh || calendarEvents.find((e) => e.timestamp >= Date.now() && e.impact === 'High') || calendarEvents[0];
  if (nextEvent) {
    const when = nextEvent.isToday ? `오늘 ${nextEvent.timeLabel}` : `${nextEvent.dateLabel} ${nextEvent.timeLabel}`;
    bullets.push(`주요 일정 체크: ${when} 예정된 ${nextEvent.title}${nextEvent.desc ? ` (${nextEvent.desc})` : ''} 결과에 따른 변동성에 유의하세요.`);
  } else {
    bullets.push('주요 일정 체크: 단기 핵심 경제지표 공백 구간으로 기업 실적과 수급 흐름이 방향성을 좌우할 전망입니다.');
  }

  const watchpoint = nextEvent
    ? `${nextEvent.isToday ? '오늘' : nextEvent.dateLabel} ${nextEvent.timeLabel} ${nextEvent.title} 발표 전후 환율·금리 변동성을 확인하세요.`
    : '원/달러 환율과 미 10년물 국채금리 방향성에 따른 외국인 수급 변화를 점검하세요.';

  return {
    mode: 'auto',
    model: 'rule-engine',
    headline,
    bullets,
    sentiment: {
      label: sentimentLabel,
      tone: sentimentTone,
      score,
      reason: `주요 증시 평균 ${fmtSigned(avgMove)}${Number.isFinite(vix) ? `, VIX ${vix.toFixed(1)}` : ''}`
    },
    keywords: extractKeywords(articles),
    watchpoint,
    generatedAt: Date.now()
  };
}

async function callGeminiBriefing({ quotes, extras, articles, calendarEvents }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const marketLines = Object.entries(quotes)
    .slice(0, 12)
    .map(([sym, q]) => {
      const pct = pctChange(q);
      return `${sym}: ${q.regularMarketPrice ?? '-'} (${fmtSigned(pct)})`;
    })
    .join('\n');

  const newsLines = articles
    .slice(0, 8)
    .map((a, idx) => `${idx + 1}. [${a.domain}] ${a.title}`)
    .join('\n');

  const eventLines = calendarEvents
    .slice(0, 6)
    .map((e) => `- ${e.dateLabel} ${e.timeLabel} ${e.title} (${e.impact}) ${e.desc}`)
    .join('\n');

  const extraLine = [
    Number.isFinite(extras?.kimchiPremium) ? `김치프리미엄: ${extras.kimchiPremium}%` : '',
    extras?.fearGreed ? `크립토 공포탐욕지수: ${extras.fearGreed.value}(${extras.fearGreed.labelKo})` : ''
  ].filter(Boolean).join(', ');

  const prompt = `당신은 한국 개인·기관 투자자를 위한 수석 경제 애널리스트입니다.
아래 실시간 시세, 최신 뉴스, 경제 캘린더를 분석해 JSON 형식으로 간결하고 객관적인 한국어 시황 브리핑을 작성하세요.

[실시간 시장 지표]
${marketLines}
${extraLine ? `[보조 지표] ${extraLine}` : ''}

[최신 주요 뉴스]
${newsLines || '없음'}

[예정 경제 일정 (KST)]
${eventLines || '없음'}

반드시 아래 JSON 스키마만 출력하세요:
{
  "headline": "오늘 시황을 한 문장(55자 이내)으로 요약",
  "bullets": ["핵심 요약 1 (증시·환율·금리 중심, 90자 이내)", "핵심 요약 2 (주요 뉴스 이슈 중심, 90자 이내)", "핵심 요약 3 (경제 일정·리스크/기회 요인, 90자 이내)"],
  "sentiment": {
    "label": "강세 | 중립 | 관망 | 경계 중 하나",
    "tone": "bullish | neutral | cautious | bearish 중 하나",
    "score": 0에서 100 사이 정수(50이 중립, 높을수록 강세),
    "reason": "판단 근거 30자 이내"
  },
  "keywords": ["핵심키워드1", "핵심키워드2", "핵심키워드3", "핵심키워드4"],
  "watchpoint": "오늘 투자자가 체크할 한 줄 관전 포인트 (70자 이내)"
}`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.3,
        responseMimeType: 'application/json'
      }
    }),
    signal: AbortSignal.timeout(8500)
  });

  if (!response.ok) {
    throw new Error(`Gemini API ${response.status}`);
  }

  const payload = await response.json();
  const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) throw new Error('Empty Gemini response');

  const parsed = JSON.parse(rawText);
  if (!parsed.headline || !Array.isArray(parsed.bullets) || parsed.bullets.length === 0) {
    throw new Error('Malformed Gemini briefing JSON');
  }

  return {
    mode: 'gemini',
    model,
    headline: String(parsed.headline),
    bullets: parsed.bullets.slice(0, 3).map(String),
    sentiment: {
      label: String(parsed.sentiment?.label || '중립'),
      tone: ['bullish', 'neutral', 'cautious', 'bearish'].includes(parsed.sentiment?.tone) ? parsed.sentiment.tone : 'neutral',
      score: Math.max(0, Math.min(100, Number(parsed.sentiment?.score) || 50)),
      reason: String(parsed.sentiment?.reason || '')
    },
    keywords: Array.isArray(parsed.keywords) ? parsed.keywords.slice(0, 5).map(String) : extractKeywords(articles),
    watchpoint: String(parsed.watchpoint || ''),
    generatedAt: Date.now()
  };
}

export async function generateBriefing({ force = false } = {}) {
  const { data } = await getCached(
    'ai:briefing',
    900_000, // 15 minutes
    async () => {
      const [marketData, articles, calendarEvents] = await Promise.all([
        markets({ force: false }).catch(() => ({ quotes: {}, extras: null })),
        news({ topic: 'all', limit: 10, force: false }).catch(() => []),
        events({ force: false }).catch(() => [])
      ]);

      const context = {
        quotes: marketData.quotes || {},
        extras: marketData.extras || null,
        articles: Array.isArray(articles) ? articles : [],
        calendarEvents: Array.isArray(calendarEvents) ? calendarEvents : []
      };

      if (process.env.GEMINI_API_KEY) {
        try {
          const aiResult = await callGeminiBriefing(context);
          if (aiResult) return aiResult;
        } catch (error) {
          console.warn(`[briefing] Gemini unavailable, falling back to auto summary: ${error.message}`);
        }
      }

      return buildRuleBasedBriefing(context);
    },
    { force }
  );

  return data;
}
