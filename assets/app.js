const MACRO_ASSETS = [
  ['^KS11', '코스피', 'KOSPI'],
  ['^KQ11', '코스닥', 'KOSDAQ'],
  ['^GSPC', 'S&P 500', '미국'],
  ['^IXIC', '나스닥', '미국'],
  ['KRW=X', '원/달러', 'KRW / USD'],
  ['^TNX', '미 10년 국채', 'US 10Y'],
  ['^VIX', 'VIX 공포지수', '변동성'],
  ['CL=F', 'WTI 유가', '원유'],
  ['GC=F', '금 선물', 'GOLD'],
  ['BTC-USD', '비트코인', 'BTC / USD']
];

const DEFAULT_WATCHLIST = [
  { symbol: '005930.KS', name: '삼성전자' },
  { symbol: '000660.KS', name: 'SK하이닉스' },
  { symbol: 'NVDA', name: '엔비디아' },
  { symbol: 'AAPL', name: '애플' },
  { symbol: 'TSLA', name: '테슬라' },
  { symbol: 'ETH-USD', name: '이더리움' }
];

const WATCHLIST_PRESETS = [
  { symbol: 'MSFT', name: '마이크로소프트' },
  { symbol: '035420.KS', name: 'NAVER' },
  { symbol: '005380.KS', name: '현대차' },
  { symbol: 'QQQ', name: 'QQQ ETF' },
  { symbol: 'SOL-USD', name: '솔라나' }
];

const NEWS_TABS = [
  { id: 'all', label: '전체' },
  { id: 'kr', label: '국내증시' },
  { id: 'us', label: '미국증시' },
  { id: 'tech', label: '반도체·AI' },
  { id: 'macro', label: '금리·환율' },
  { id: 'realestate', label: '부동산' },
  { id: 'crypto', label: '코인' },
  { id: 'saved', label: '★ 스크랩' }
];

const STORAGE_KEYS = {
  theme: 'econ_dash_theme',
  palette: 'econ_dash_palette',
  interval: 'econ_dash_interval',
  watchInterval: 'econ_dash_watch_interval',
  watchlist: 'econ_dash_watchlist_v2',
  bookmarks: 'econ_dash_bookmarks_v1'
};

const state = {
  topic: 'all',
  searchQuery: '',
  eventFilter: 'all',
  events: [],
  quotes: {},
  extras: null,
  marketsLoaded: false,
  loadingSymbols: new Set(),
  flashSymbols: new Map(),
  watchSearchResults: [],
  watchSearchIndex: -1,
  watchSearchTimer: null,
  watchSearchController: null,
  watchFeedbackTimer: null,
  watchlist: loadJSON(STORAGE_KEYS.watchlist, DEFAULT_WATCHLIST),
  bookmarks: loadJSON(STORAGE_KEYS.bookmarks, []),
  refreshTimer: null,
  watchRefreshTimer: null,
  watchRefreshing: false,
  clockTimer: null
};

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota issues
  }
}

function escapeHTML(v = '') {
  return String(v).replace(/[&<>'"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
}

function keyOf(symbol) {
  return symbol.replace(/[^a-z0-9]/gi, '');
}

function timeAgo(v) {
  if (!v) return '방금';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  const mins = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
  if (mins < 60) return `${mins || 1}분 전`;
  if (mins < 1440) return `${Math.round(mins / 60)}시간 전`;
  return `${Math.round(mins / 1440)}일 전`;
}

function fmtPrice(n, symbol, currency = '') {
  if (!Number.isFinite(n)) return '—';
  if (symbol === 'KRW=X') return `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}원`;
  if (symbol === '^TNX') return `${n.toFixed(2)}%`;
  if (symbol === '^VIX') return n.toFixed(2);
  if (symbol === 'BTC-USD' || symbol === 'ETH-USD') return '$' + n.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (symbol === 'CL=F' || symbol === 'GC=F') return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (symbol.endsWith('.KS') || symbol.endsWith('.KQ') || currency === 'KRW') {
    return `${Math.round(n).toLocaleString('ko-KR')}원`;
  }
  if (currency === 'USD' && !symbol.startsWith('^')) {
    return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function buildSparklineSVG(points = [], cls = 'flat', width = 68, height = 26) {
  if (!Array.isArray(points) || points.length < 2) {
    return `<svg class="sparkline" viewBox="0 0 ${width} ${height}" aria-hidden="true"></svg>`;
  }
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const padY = 3;
  const usableH = height - padY * 2;

  const coords = points.map((val, i) => {
    const x = (i / (points.length - 1)) * (width - 4) + 2;
    const y = height - padY - ((val - min) / span) * usableH;
    return [Number(x.toFixed(1)), Number(y.toFixed(1))];
  });

  const linePath = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join(' ');
  const areaPath = `${linePath} L${coords.at(-1)[0]} ${height} L${coords[0][0]} ${height} Z`;
  const [lastX, lastY] = coords.at(-1);
  const strokeColor = cls === 'up' ? 'var(--up)' : cls === 'down' ? 'var(--down)' : 'var(--muted)';
  const fillColor = cls === 'up' ? 'var(--up-soft)' : cls === 'down' ? 'var(--down-soft)' : 'transparent';

  return `
    <svg class="sparkline" viewBox="0 0 ${width} ${height}" aria-hidden="true">
      <path d="${areaPath}" fill="${fillColor}" />
      <path d="${linePath}" fill="none" stroke="${strokeColor}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
      <circle cx="${lastX}" cy="${lastY}" r="2.2" fill="${strokeColor}" />
    </svg>
  `;
}

/* Theme & Palette */
function applyPreferences() {
  const savedTheme = localStorage.getItem(STORAGE_KEYS.theme);
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = savedTheme || (prefersDark ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', theme);

  const palette = localStorage.getItem(STORAGE_KEYS.palette) || 'kr';
  document.documentElement.setAttribute('data-palette', palette);

  const themeBtn = document.querySelector('#toggle-theme');
  if (themeBtn) {
    themeBtn.textContent = theme === 'dark' ? '☀ 라이트' : '☾ 다크';
  }

  const paletteBtn = document.querySelector('#toggle-palette');
  if (paletteBtn) {
    paletteBtn.textContent = palette === 'kr' ? '한국색(↑빨강)' : '글로벌색(↑초록)';
    paletteBtn.classList.toggle('active', palette === 'kr');
  }

  const savedInterval = localStorage.getItem(STORAGE_KEYS.interval);
  const select = document.querySelector('#interval');
  if (savedInterval !== null && select) {
    select.value = savedInterval;
  }

  const savedWatchInterval = localStorage.getItem(STORAGE_KEYS.watchInterval);
  const watchSelect = document.querySelector('#watch-interval');
  if (savedWatchInterval !== null && watchSelect) {
    watchSelect.value = savedWatchInterval;
  }
}

function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme') || 'light';
  const next = cur === 'dark' ? 'light' : 'dark';
  localStorage.setItem(STORAGE_KEYS.theme, next);
  applyPreferences();
}

function togglePalette() {
  const cur = document.documentElement.getAttribute('data-palette') || 'kr';
  const next = cur === 'kr' ? 'global' : 'kr';
  localStorage.setItem(STORAGE_KEYS.palette, next);
  applyPreferences();
}

/* Global Market Clocks */
function getZonedTimeParts(timeZone) {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(now);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = Number(map.hour) % 24;
  const minute = Number(map.minute);
  return {
    weekday: map.weekday,
    minutes: hour * 60 + minute,
    hhmm: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
  };
}

function marketSessionStatus(name, tz, openMin, closeMin, preOpenMin = null) {
  const { weekday, minutes, hhmm } = getZonedTimeParts(tz);
  const isWeekend = weekday === 'Sat' || weekday === 'Sun';
  let dot = '';
  let label = '마감';

  if (!isWeekend) {
    if (minutes >= openMin && minutes < closeMin) {
      dot = 'open';
      label = '개장 중';
    } else if (preOpenMin !== null && minutes >= preOpenMin && minutes < openMin) {
      dot = 'pre';
      label = '프리마켓';
    }
  }
  return { name, dot, label, hhmm };
}

function renderClocks() {
  const sessions = [
    marketSessionStatus('서울 KRX', 'Asia/Seoul', 9 * 60, 15 * 60 + 30, 8 * 60 + 30),
    marketSessionStatus('뉴욕 NYSE', 'America/New_York', 9 * 60 + 30, 16 * 60, 4 * 60),
    marketSessionStatus('도쿄 TSE', 'Asia/Tokyo', 9 * 60, 15 * 60 + 30),
    marketSessionStatus('홍콩 HKEX', 'Asia/Hong_Kong', 9 * 60 + 30, 16 * 60)
  ];

  const listEl = document.querySelector('#clock-list');
  if (listEl) {
    listEl.innerHTML = sessions
      .map(
        (s) => `
          <span class="clock-item">
            <span class="clock-dot ${s.dot}"></span>
            <span class="clock-name">${s.name}</span>
            <span class="clock-status">${s.label} (${s.hhmm})</span>
          </span>
        `
      )
      .join('');
  }

  const nowEl = document.querySelector('#clock-now');
  if (nowEl) {
    nowEl.textContent = `KST ${new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul',
      month: 'numeric',
      day: 'numeric',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(new Date())}`;
  }
}

/* Macro Metrics & Extras */
function renderMarketShell() {
  const metricsEl = document.querySelector('#metrics');
  metricsEl.innerHTML = MACRO_ASSETS.map(
    ([symbol, name, caption]) => `
      <article class="metric" id="m-${keyOf(symbol)}">
        <div class="metric-label"><span>${escapeHTML(name)}</span><span>${escapeHTML(caption)}</span></div>
        <div class="metric-main">
          <div>
            <div class="metric-value">—</div>
            <div class="metric-change flat">불러오는 중</div>
          </div>
          <div class="metric-spark"></div>
        </div>
      </article>
    `
  ).join('');
}

function computeQuoteDisplay(symbol, quote) {
  const p = quote?.regularMarketPrice;
  const prev = quote?.regularMarketPreviousClose;
  const pct = Number.isFinite(p) && Number.isFinite(prev) && prev ? ((p - prev) / prev) * 100 : null;
  const cls = pct === null ? 'flat' : pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';

  const quoteDate = quote?.regularMarketTime ? new Date(quote.regularMarketTime * 1000) : null;
  const isToday = quoteDate && quoteDate.toLocaleDateString('ko-KR') === new Date().toLocaleDateString('ko-KR');
  const stateMap = { REGULAR: '장중', PRE: '프리', POST: '애프터', CLOSED: '마감', POSTPOST: '마감', PREPRE: '마감' };
  const rawState = stateMap[quote?.marketState] || quote?.marketState || (isToday ? new Intl.DateTimeFormat('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false }).format(quoteDate) : '전일 마감');
  const changeLabel = pct === null ? '—' : `${pct > 0 ? '+' : ''}${pct.toFixed(2)}% · ${rawState}`;

  return { price: fmtPrice(p, symbol, quote?.currency), changeLabel, cls, pct };
}

function updateMacroCards(quotes) {
  for (const [symbol] of MACRO_ASSETS) {
    const quote = quotes[symbol];
    const card = document.querySelector('#m-' + keyOf(symbol));
    if (!card || !quote) continue;
    const { price, changeLabel, cls } = computeQuoteDisplay(symbol, quote);
    card.querySelector('.metric-value').textContent = price;
    const changeEl = card.querySelector('.metric-change');
    changeEl.textContent = changeLabel;
    changeEl.className = `metric-change ${cls}`;
    card.querySelector('.metric-spark').innerHTML = buildSparklineSVG(quote.sparkline, cls, 68, 26);
  }
}

function renderExtras(extras, quotes) {
  const kimpEl = document.querySelector('#extra-kimp');
  const kimpSubEl = document.querySelector('#extra-kimp-sub');
  if (kimpEl) {
    if (Number.isFinite(extras?.kimchiPremium)) {
      const k = extras.kimchiPremium;
      kimpEl.textContent = `${k > 0 ? '+' : ''}${k.toFixed(2)}%`;
      kimpEl.className = `extra-val ${k > 3 ? 'up' : k < 0 ? 'down' : 'flat'}`;
      kimpSubEl.textContent = Number.isFinite(extras.btcKrw)
        ? `업비트 BTC ${Math.round(extras.btcKrw).toLocaleString('ko-KR')}원`
        : '업비트 vs 글로벌 환산가';
    } else {
      kimpEl.textContent = '—';
      kimpSubEl.textContent = '국내외 BTC 가격차 계산 중';
    }
  }

  const fngEl = document.querySelector('#extra-fng');
  const fngSubEl = document.querySelector('#extra-fng-sub');
  const fngThumb = document.querySelector('#fng-thumb');
  if (fngEl) {
    if (extras?.fearGreed) {
      const { value, labelKo } = extras.fearGreed;
      fngEl.textContent = `${value} / 100`;
      fngSubEl.textContent = `크립토 시장 심리 · ${labelKo}`;
      if (fngThumb) fngThumb.style.left = `${Math.max(4, Math.min(96, value))}%`;
    } else {
      fngEl.textContent = '—';
      fngSubEl.textContent = '공포·탐욕 지수 연결 중';
    }
  }

  const vixEl = document.querySelector('#extra-vix');
  const vixSubEl = document.querySelector('#extra-vix-sub');
  if (vixEl) {
    const vix = quotes?.['^VIX']?.regularMarketPrice;
    if (Number.isFinite(vix)) {
      const regime = vix >= 30 ? '고변동성 경계' : vix >= 20 ? '변동성 확대 구간' : vix >= 15 ? '보통 (안정권)' : '저변동성 낙관';
      vixEl.textContent = vix.toFixed(2);
      vixEl.className = `extra-val ${vix >= 22 ? 'down' : vix <= 15 ? 'up' : 'flat'}`;
      vixSubEl.textContent = `월가 공포지수 · ${regime}`;
    } else {
      vixEl.textContent = '—';
      vixSubEl.textContent = 'S&P500 내재변동성';
    }
  }
}

/* Custom Watchlist & Symbol Search */
function normalizeTickerInput(raw) {
  const cleaned = String(raw || '').trim().toUpperCase();
  if (!cleaned) return '';
  if (/^\d{6}$/.test(cleaned)) return `${cleaned}.KS`;
  return cleaned;
}

function setWatchFeedback(message = '', tone = '') {
  const el = document.querySelector('#watch-feedback');
  if (!el) return;
  clearTimeout(state.watchFeedbackTimer);
  el.textContent = message;
  el.className = `watch-feedback ${tone}`.trim();
  if (message) {
    state.watchFeedbackTimer = setTimeout(() => {
      el.textContent = '';
      el.className = 'watch-feedback';
    }, 3600);
  }
}

function hideWatchSearchResults() {
  const box = document.querySelector('#watch-results');
  if (!box) return;
  box.hidden = true;
  state.watchSearchIndex = -1;
}

function renderWatchSearchResults(items, rawQuery = '', isLoading = false) {
  const box = document.querySelector('#watch-results');
  if (!box) return;

  if (isLoading) {
    box.innerHTML = '<div class="watch-result-empty">종목 검색 중…</div>';
    box.hidden = false;
    return;
  }

  const existing = new Set(state.watchlist.map((w) => w.symbol));
  const list = Array.isArray(items) ? [...items] : [];

  // Offer direct ticker fallback if input looks like a valid ticker not already in results
  const directCandidate = normalizeTickerInput(rawQuery);
  if (
    directCandidate &&
    /^[A-Za-z0-9.^=\-_]{1,20}$/.test(directCandidate) &&
    !list.some((it) => it.symbol === directCandidate)
  ) {
    list.push({
      symbol: directCandidate,
      name: `${directCandidate} 티커 직접 추가`,
      exchange: '직접 입력',
      isDirect: true
    });
  }

  state.watchSearchResults = list;
  state.watchSearchIndex = -1;

  if (!list.length) {
    box.innerHTML = `<div class="watch-result-empty">"${escapeHTML(rawQuery)}"에 해당하는 종목이 없습니다.</div>`;
    box.hidden = false;
    return;
  }

  box.innerHTML = list
    .map((item, idx) => {
      const already = existing.has(item.symbol);
      const displayName = item.isDirect ? item.symbol : item.name;
      return `
        <button
          type="button"
          class="watch-result-item"
          role="option"
          data-pick-idx="${idx}"
          ${already ? 'disabled' : ''}
        >
          <div class="watch-result-main">
            <div class="watch-result-name">${escapeHTML(item.name)}</div>
            <div class="watch-result-meta">
              <span>${escapeHTML(item.symbol)}</span>
              ${item.exchange ? `<span class="watch-result-exch">${escapeHTML(item.exchange)}</span>` : ''}
            </div>
          </div>
          <span class="watch-result-action ${already ? 'added' : ''}" data-label="${escapeHTML(displayName)}">${already ? '추가됨 ✓' : '+ 추가'}</span>
        </button>
      `;
    })
    .join('');

  box.hidden = false;
}

async function runSymbolSearch(rawQuery) {
  const q = String(rawQuery || '').trim();
  if (!q) {
    state.watchSearchResults = [];
    hideWatchSearchResults();
    return [];
  }

  if (state.watchSearchController) state.watchSearchController.abort();
  state.watchSearchController = new AbortController();
  renderWatchSearchResults([], q, true);

  try {
    const r = await fetch(`/api/symbol-search?q=${encodeURIComponent(q)}`, {
      signal: state.watchSearchController.signal
    });
    if (!r.ok) throw new Error(r.status);
    const items = await r.json();
    renderWatchSearchResults(items, q, false);
    return state.watchSearchResults;
  } catch (error) {
    if (error.name === 'AbortError') return [];
    console.warn('symbol search unavailable', error);
    renderWatchSearchResults([], q, false);
    return state.watchSearchResults;
  }
}

function renderWatchlist() {
  const listEl = document.querySelector('#watchlist');
  if (!state.watchlist.length) {
    listEl.innerHTML = '<li class="empty" style="display:block;border:none">관심 종목을 검색해 추가해 보세요. (예: 카카오, 에코프로, NVDA)</li>';
  } else {
    const total = state.watchlist.length;
    listEl.innerHTML = state.watchlist
      .map((item, idx) => {
        const quote = state.quotes[item.symbol];
        const isPending = !state.marketsLoaded || state.loadingSymbols.has(item.symbol);
        const display = quote
          ? computeQuoteDisplay(item.symbol, quote)
          : { price: '—', changeLabel: isPending ? '시세 조회 중' : '시세 없음', cls: 'flat' };
        const labelName = item.name || quote?.shortName || item.symbol;
        const flashCls = state.flashSymbols.get(item.symbol) || '';
        return `
          <li class="${flashCls}" draggable="true" data-watch-idx="${idx}" data-watch-symbol="${escapeHTML(item.symbol)}">
            <span class="watch-handle" title="드래그하여 순서 변경" aria-hidden="true">⋮⋮</span>
            <div style="min-width:0">
              <div class="watch-name" title="${escapeHTML(labelName)}">${escapeHTML(labelName)}</div>
              <div class="watch-symbol">${escapeHTML(item.symbol)}</div>
            </div>
            <div class="watch-spark">${buildSparklineSVG(quote?.sparkline, display.cls, 48, 22)}</div>
            <div>
              <div class="watch-price">${escapeHTML(display.price)}</div>
              <div class="watch-move ${display.cls}">${escapeHTML(display.changeLabel)}</div>
            </div>
            <div class="watch-actions">
              <div class="watch-order-btns">
                <button class="watch-move-btn" type="button" data-move-idx="${idx}" data-move-dir="-1" title="위로 이동" aria-label="${escapeHTML(labelName)} 위로 이동" ${idx === 0 ? 'disabled' : ''}>▲</button>
                <button class="watch-move-btn" type="button" data-move-idx="${idx}" data-move-dir="1" title="아래로 이동" aria-label="${escapeHTML(labelName)} 아래로 이동" ${idx === total - 1 ? 'disabled' : ''}>▼</button>
              </div>
              <button class="watch-del" type="button" data-remove-symbol="${escapeHTML(item.symbol)}" title="워치리스트에서 제거" aria-label="${escapeHTML(labelName)} 제거">×</button>
            </div>
          </li>
        `;
      })
      .join('');
  }

  const presetsEl = document.querySelector('#watch-presets');
  if (presetsEl) {
    const existing = new Set(state.watchlist.map((w) => w.symbol));
    const available = WATCHLIST_PRESETS.filter((p) => !existing.has(p.symbol));
    presetsEl.innerHTML = available
      .map((p) => `<button type="button" class="preset-chip" data-add-symbol="${escapeHTML(p.symbol)}" data-add-name="${escapeHTML(p.name)}">+ ${escapeHTML(p.name)}</button>`)
      .join('');
  }
}

function reorderWatchlist(fromIdx, toIdx) {
  const len = state.watchlist.length;
  if (fromIdx < 0 || fromIdx >= len || toIdx < 0 || toIdx >= len || fromIdx === toIdx) return;
  const [moved] = state.watchlist.splice(fromIdx, 1);
  state.watchlist.splice(toIdx, 0, moved);
  saveJSON(STORAGE_KEYS.watchlist, state.watchlist);
  renderWatchlist();
}

async function addWatchlistSymbol(rawSymbol, optionalName = '') {
  const symbol = normalizeTickerInput(rawSymbol);
  if (!symbol || !/^[A-Za-z0-9.^=\-_]{1,20}$/.test(symbol)) {
    setWatchFeedback('종목명을 검색해 목록에서 선택하거나 유효한 티커를 입력해 주세요.', 'warn');
    return false;
  }
  if (state.watchlist.some((w) => w.symbol === symbol)) {
    setWatchFeedback(`${optionalName || symbol} (${symbol})은(는) 이미 워치리스트에 있습니다.`, 'warn');
    return false;
  }

  const cleanName = optionalName && !optionalName.endsWith('직접 추가') ? optionalName.trim() : '';
  state.watchlist.push({ symbol, name: cleanName });
  state.loadingSymbols.add(symbol);
  saveJSON(STORAGE_KEYS.watchlist, state.watchlist);
  renderWatchlist();
  hideWatchSearchResults();

  const symInput = document.querySelector('#watch-symbol-input');
  if (symInput) symInput.value = '';
  setWatchFeedback(`${cleanName || symbol} (${symbol}) 추가됨 · 시세 불러오는 중…`, 'ok');

  await getWatchlistQuotes(true);
  state.loadingSymbols.delete(symbol);
  renderWatchlist();

  if (state.quotes[symbol]) {
    const finalName = cleanName || state.quotes[symbol].shortName || symbol;
    setWatchFeedback(`${finalName} (${symbol}) 워치리스트에 추가되었습니다.`, 'ok');
  } else {
    setWatchFeedback(`${symbol} 추가됨 (실시간 시세를 찾지 못했습니다. 티커를 확인해 주세요.)`, 'warn');
  }
  return true;
}

function removeWatchlistSymbol(symbol) {
  state.watchlist = state.watchlist.filter((w) => w.symbol !== symbol);
  state.loadingSymbols.delete(symbol);
  saveJSON(STORAGE_KEYS.watchlist, state.watchlist);
  renderWatchlist();
  setWatchFeedback(`${symbol} 제거됨`, '');
}

/* AI Briefing */
function renderBriefing(data) {
  const modeEl = document.querySelector('#briefing-mode');
  const sentEl = document.querySelector('#briefing-sentiment');
  const headEl = document.querySelector('#briefing-headline');
  const bulletsEl = document.querySelector('#briefing-bullets');
  const watchEl = document.querySelector('#briefing-watch');
  const kwEl = document.querySelector('#briefing-keywords');

  if (!data) return;

  if (modeEl) {
    modeEl.textContent = data.mode === 'gemini' ? `✦ Gemini AI 브리핑` : `⚡ 스마트 자동 브리핑`;
    modeEl.title = data.mode === 'gemini'
      ? `모델: ${data.model || 'gemini-2.5-flash'}`
      : '실시간 시세·뉴스·일정 기반 자동 요약 (GEMINI_API_KEY 설정 시 Gemini AI 심층 요약 활성화)';
  }

  if (sentEl && data.sentiment) {
    sentEl.textContent = `시장 심리: ${data.sentiment.label} (${data.sentiment.score}점)`;
    sentEl.className = `sentiment-pill ${data.sentiment.tone || 'neutral'}`;
    sentEl.title = data.sentiment.reason || '';
  }

  if (headEl) headEl.textContent = data.headline || '';
  if (bulletsEl) {
    bulletsEl.innerHTML = (data.bullets || [])
      .map((line) => `<li>${escapeHTML(line)}</li>`)
      .join('');
  }

  if (watchEl) {
    watchEl.innerHTML = data.watchpoint ? `<b>관전 포인트:</b> ${escapeHTML(data.watchpoint)}` : '';
  }

  if (kwEl) {
    kwEl.innerHTML = (data.keywords || [])
      .map((kw) => `<button type="button" class="kw-chip" data-keyword="${escapeHTML(kw)}">#${escapeHTML(kw)}</button>`)
      .join('');
  }
}

/* News Hub + Bookmarks */
function isBookmarked(url) {
  return state.bookmarks.some((b) => b.url === url);
}

function toggleBookmark(article) {
  const idx = state.bookmarks.findIndex((b) => b.url === article.url);
  if (idx >= 0) {
    state.bookmarks.splice(idx, 1);
  } else {
    state.bookmarks.unshift({ ...article, savedAt: Date.now() });
    state.bookmarks = state.bookmarks.slice(0, 50);
  }
  saveJSON(STORAGE_KEYS.bookmarks, state.bookmarks);
  renderNewsTabs();
  if (state.topic === 'saved') {
    renderNewsList(state.bookmarks, '#news', '저장된 스크랩 기사가 없습니다. 기사 우측 ★ 버튼으로 저장해 보세요.');
  }
}

function renderNewsTabs() {
  const container = document.querySelector('#news-tabs');
  if (!container) return;
  container.innerHTML = NEWS_TABS.map((t) => {
    const label = t.id === 'saved' ? `★ 스크랩 (${state.bookmarks.length})` : t.label;
    const isActive = !state.searchQuery && state.topic === t.id;
    return `<button type="button" class="tab ${isActive ? 'active' : ''}" data-topic="${t.id}">${label}</button>`;
  }).join('');
}

function renderNewsList(items, targetSelector = '#news', emptyMessage = '표시할 뉴스가 없습니다.') {
  const container = document.querySelector(targetSelector);
  if (!container) return;
  if (!Array.isArray(items) || !items.length) {
    container.innerHTML = `<p class="empty" style="grid-column:1/-1">${escapeHTML(emptyMessage)}</p>`;
    return;
  }

  const limit = targetSelector === '#crypto-news' ? 6 : 10;
  const sliced = items.slice(0, limit);
  container.innerHTML = sliced
    .map((n, i) => {
      const saved = isBookmarked(n.url);
      return `
        <article class="story-card">
          <div>
            <div class="story-top">
              <div class="story-meta">
                <span class="tag">${i < 2 && targetSelector === '#news' ? '핵심' : '뉴스'}</span>
                <span>${escapeHTML(n.domain || '뉴스')}</span>
                <span>·</span>
                <span>${timeAgo(n.seendate)}</span>
              </div>
              <button
                type="button"
                class="bookmark-btn ${saved ? 'saved' : ''}"
                data-bookmark-idx="${i}"
                data-bookmark-target="${escapeHTML(targetSelector)}"
                title="${saved ? '스크랩 해제' : '기사 스크랩'}"
                aria-label="기사 스크랩"
              >${saved ? '★' : '☆'}</button>
            </div>
            <a class="story-link" href="${escapeHTML(n.url)}" target="_blank" rel="noopener">
              <div class="story-title">${escapeHTML(n.title)}</div>
              ${n.summary ? `<p class="story-summary">${escapeHTML(n.summary)}</p>` : ''}
            </a>
          </div>
        </article>
      `;
    })
    .join('');

  // Store rendered slice on element for bookmark toggling
  container._articles = sliced;
}

/* Economic Calendar + Countdown */
function updateCountdown() {
  const bar = document.querySelector('#countdown-bar');
  const titleEl = document.querySelector('#countdown-title');
  const timerEl = document.querySelector('#countdown-timer');
  if (!bar || !titleEl || !timerEl) return;

  const now = Date.now();
  const upcoming = state.events
    .filter((e) => Number.isFinite(e.timestamp) && e.timestamp > now)
    .sort((a, b) => {
      // Prefer next High impact within 48h, otherwise earliest event
      const aHighSoon = a.impact === 'High' && a.timestamp - now < 172800000;
      const bHighSoon = b.impact === 'High' && b.timestamp - now < 172800000;
      if (aHighSoon !== bHighSoon) return aHighSoon ? -1 : 1;
      return a.timestamp - b.timestamp;
    });

  const next = upcoming[0];
  if (!next) {
    bar.style.display = 'none';
    return;
  }

  bar.style.display = 'flex';
  const diffSec = Math.max(0, Math.floor((next.timestamp - now) / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);

  const remain = days > 0 ? `${days}일 ${hours}시간 후` : hours > 0 ? `${hours}시간 ${mins}분 후` : `${mins || 1}분 후`;
  titleEl.textContent = `⏱ 다음 주요 일정: ${next.title}`;
  timerEl.textContent = remain;
}

function renderEvents() {
  const el = document.querySelector('#events');
  const filtered = state.events.filter((e) => {
    if (state.eventFilter === 'high') return e.impact === 'High';
    if (state.eventFilter === 'us') return e.countryCode === 'USD' || e.country === '미국';
    if (state.eventFilter === 'kr') return e.countryCode === 'KRW' || e.country === '한국';
    if (state.eventFilter === 'other') return !['USD', 'KRW'].includes(e.countryCode) && !['미국', '한국'].includes(e.country);
    return true;
  });

  if (!filtered.length) {
    el.innerHTML = '<p class="empty">선택한 조건에 해당하는 이번 주 일정이 없습니다.</p>';
    return;
  }

  el.innerHTML = filtered
    .slice(0, 12)
    .map(
      (e) => `
        <div class="event">
          <div class="event-time">
            <div class="event-day">${
              e.isToday
                ? '<span class="event-badge badge-today">오늘</span>'
                : e.isTomorrow
                  ? '<span class="event-badge badge-tomorrow">내일</span>'
                  : `<span class="day-text">${escapeHTML(e.dateLabel)}</span>`
            }</div>
            <time>${escapeHTML(e.timeLabel)}</time>
          </div>
          <div class="event-body">
            <div class="event-header">
              <b>${escapeHTML(e.title)}<span class="${e.impact === 'High' ? 'badge-high' : 'badge-mid'}">${e.impact === 'High' ? '중요' : '주요'}</span></b>
              ${
                e.sourceUrl
                  ? `<a class="event-source" href="${escapeHTML(e.sourceUrl)}" target="_blank" rel="noopener" title="${escapeHTML(e.sourceName || '공식처')} 바로가기">${escapeHTML(e.sourceName || '공식처')} <span>↗</span></a>`
                  : ''
              }
            </div>
            ${e.desc ? `<p>${escapeHTML(e.desc)}</p>` : ''}
          </div>
        </div>
      `
    )
    .join('');

  updateCountdown();
}

/* API Fetching */
function formatClockTime(date = new Date()) {
  return new Intl.DateTimeFormat('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).format(date);
}

function updateWatchStamp() {
  const el = document.querySelector('#watch-stamp');
  if (el) el.textContent = `${formatClockTime()} 갱신`;
}

function recordPriceFlashes(prevQuotes, nextQuotes) {
  state.flashSymbols.clear();
  for (const item of state.watchlist) {
    const oldPrice = prevQuotes[item.symbol]?.regularMarketPrice;
    const newPrice = nextQuotes[item.symbol]?.regularMarketPrice;
    if (Number.isFinite(oldPrice) && Number.isFinite(newPrice) && oldPrice !== newPrice) {
      state.flashSymbols.set(item.symbol, newPrice > oldPrice ? 'flash-up' : 'flash-down');
    }
  }
  if (state.flashSymbols.size) {
    setTimeout(() => {
      state.flashSymbols.clear();
    }, 950);
  }
}

async function getMarkets(force = false) {
  try {
    const watchMode = document.querySelector('#watch-interval')?.value || 'sync';
    const includeWatchlist = force || !state.marketsLoaded || watchMode !== '0';
    const customSymbols = includeWatchlist ? state.watchlist.map((w) => w.symbol).join(',') : '';
    const params = new URLSearchParams();
    if (customSymbols) params.set('symbols', customSymbols);
    if (force) params.set('force', '1');
    const r = await fetch(`/api/markets?${params.toString()}`);
    if (!r.ok) throw new Error(r.status);
    const payload = await r.json();
    const prevQuotes = state.quotes;
    const nextQuotes = payload.quotes || payload;
    if (includeWatchlist) recordPriceFlashes(prevQuotes, nextQuotes);
    state.quotes = { ...prevQuotes, ...nextQuotes };
    state.extras = payload.extras || null;
    state.marketsLoaded = true;
    updateMacroCards(state.quotes);
    renderExtras(state.extras, state.quotes);
    renderWatchlist();
    if (includeWatchlist) updateWatchStamp();
  } catch (error) {
    console.warn('market unavailable', error);
  } finally {
    document.querySelector('#metrics')?.classList.remove('loading');
  }
}

async function getWatchlistQuotes(force = false) {
  if (!state.watchlist.length || state.watchRefreshing) return;
  const btn = document.querySelector('#watch-refresh-btn');
  state.watchRefreshing = true;
  if (btn) {
    btn.disabled = true;
    btn.classList.add('spinning');
  }
  try {
    const symbols = state.watchlist.map((w) => w.symbol).join(',');
    const params = new URLSearchParams({ symbols, only: '1' });
    if (force) params.set('force', '1');
    const r = await fetch(`/api/markets?${params.toString()}`);
    if (!r.ok) throw new Error(r.status);
    const payload = await r.json();
    const incoming = payload.quotes || {};
    recordPriceFlashes(state.quotes, incoming);
    state.quotes = { ...state.quotes, ...incoming };
    state.marketsLoaded = true;
    renderWatchlist();
    updateWatchStamp();
  } catch (error) {
    console.warn('watchlist quotes unavailable', error);
  } finally {
    state.watchRefreshing = false;
    if (btn) {
      btn.disabled = false;
      btn.classList.remove('spinning');
    }
  }
}

async function getNews(force = false) {
  if (state.topic === 'saved' && !state.searchQuery) {
    renderNewsList(state.bookmarks, '#news', '저장된 스크랩 기사가 없습니다. 기사 우측 ★ 버튼으로 저장해 보세요.');
    return;
  }

  const labelEl = document.querySelector('#news-source-label');
  if (labelEl) {
    labelEl.textContent = state.searchQuery
      ? `검색: "${state.searchQuery}"`
      : `${NEWS_TABS.find((t) => t.id === state.topic)?.label || '전체'} · 중복 제거`;
  }

  try {
    const params = new URLSearchParams({ topic: state.topic, limit: '12' });
    if (state.searchQuery) params.set('q', state.searchQuery);
    if (force) params.set('force', '1');
    const r = await fetch(`/api/news?${params.toString()}`);
    if (!r.ok) throw new Error(r.status);
    const articles = await r.json();
    renderNewsList(articles, '#news', state.searchQuery ? `"${state.searchQuery}" 검색 결과가 없습니다.` : '최신 뉴스를 불러오지 못했습니다.');
  } catch (error) {
    console.warn('news unavailable', error);
    if (!document.querySelector('#news .story-card')) {
      renderNewsList([], '#news', '뉴스 서버와 연결을 다시 시도하고 있습니다.');
    }
  }
}

async function getCryptoNews(force = false) {
  try {
    const r = await fetch(`/api/crypto-news${force ? '?force=1' : ''}`);
    if (!r.ok) throw new Error(r.status);
    const articles = await r.json();
    renderNewsList(articles, '#crypto-news', '최신 코인 뉴스가 없습니다.');
  } catch (error) {
    console.warn('crypto news unavailable', error);
    if (!document.querySelector('#crypto-news .story-card')) {
      renderNewsList([], '#crypto-news', '코인 뉴스 연결을 다시 시도하고 있습니다.');
    }
  }
}

async function getEvents(force = false) {
  try {
    const r = await fetch(`/api/events${force ? '?force=1' : ''}`);
    if (!r.ok) throw new Error(r.status);
    const data = await r.json();
    if (!Array.isArray(data)) throw new Error('invalid events');
    state.events = data;
    renderEvents();
  } catch (error) {
    console.warn('events unavailable', error);
    if (!state.events.length) {
      document.querySelector('#events').innerHTML = '<p class="empty">일정 정보를 불러오는 중 문제가 발생했습니다.</p>';
    }
  }
}

async function getBriefing(force = false) {
  const btn = document.querySelector('#refresh-briefing');
  if (btn) btn.disabled = true;
  try {
    const r = await fetch(`/api/briefing${force ? '?force=1' : ''}`);
    if (!r.ok) throw new Error(r.status);
    const data = await r.json();
    renderBriefing(data);
  } catch (error) {
    console.warn('briefing unavailable', error);
    document.querySelector('#briefing-headline').textContent = '시황 브리핑을 준비하는 중입니다. 잠시 후 다시 시도해 주세요.';
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function refreshAll(force = false) {
  const btn = document.querySelector('#refresh');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '갱신 중…';
  }
  await Promise.allSettled([
    getMarkets(force),
    getNews(force),
    getCryptoNews(force),
    getEvents(force),
    getBriefing(force)
  ]);
  const stampEl = document.querySelector('#stamp');
  if (stampEl) {
    stampEl.textContent = `마지막 갱신 ${new Intl.DateTimeFormat('ko-KR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).format(new Date())}`;
  }
  if (btn) {
    btn.disabled = false;
    btn.textContent = '지금 갱신';
  }
}

function scheduleRefresh() {
  clearInterval(state.refreshTimer);
  const seconds = Number(document.querySelector('#interval').value);
  localStorage.setItem(STORAGE_KEYS.interval, String(seconds));
  if (seconds > 0) {
    state.refreshTimer = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      refreshAll(false);
    }, seconds * 1000);
  }
}

function scheduleWatchlistRefresh() {
  clearInterval(state.watchRefreshTimer);
  const select = document.querySelector('#watch-interval');
  if (!select) return;
  const mode = select.value;
  localStorage.setItem(STORAGE_KEYS.watchInterval, mode);
  if (mode === 'sync' || mode === '0') return;

  const seconds = Number(mode);
  if (seconds > 0) {
    state.watchRefreshTimer = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      // Bypass 10s edge cache for ultra-short intervals so prices feel truly live
      getWatchlistQuotes(seconds <= 15);
    }, seconds * 1000);
  }
}

function bindEvents() {
  document.querySelector('#refresh')?.addEventListener('click', () => refreshAll(true));
  document.querySelector('#interval')?.addEventListener('change', scheduleRefresh);
  document.querySelector('#watch-interval')?.addEventListener('change', () => {
    scheduleWatchlistRefresh();
    const val = document.querySelector('#watch-interval')?.value;
    if (val && val !== '0' && val !== 'sync') {
      getWatchlistQuotes(true);
    }
  });
  document.querySelector('#watch-refresh-btn')?.addEventListener('click', () => getWatchlistQuotes(true));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const watchMode = document.querySelector('#watch-interval')?.value;
    if (watchMode && watchMode !== '0' && watchMode !== 'sync') {
      getWatchlistQuotes(false);
    }
  });
  document.querySelector('#toggle-theme')?.addEventListener('click', toggleTheme);
  document.querySelector('#toggle-palette')?.addEventListener('click', togglePalette);
  document.querySelector('#refresh-briefing')?.addEventListener('click', () => getBriefing(true));

  // News category tabs
  document.querySelector('#news-tabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-topic]');
    if (!btn) return;
    state.topic = btn.dataset.topic;
    state.searchQuery = '';
    const input = document.querySelector('#news-search-input');
    if (input) input.value = '';
    renderNewsTabs();
    getNews(false);
  });

  // News search form
  document.querySelector('#news-search-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = document.querySelector('#news-search-input')?.value.trim() || '';
    state.searchQuery = q;
    if (!q && state.topic === 'saved') state.topic = 'all';
    renderNewsTabs();
    getNews(false);
  });

  document.querySelector('#news-search-clear')?.addEventListener('click', () => {
    state.searchQuery = '';
    const input = document.querySelector('#news-search-input');
    if (input) input.value = '';
    renderNewsTabs();
    getNews(false);
  });

  // Click briefing keyword chip -> search news
  document.querySelector('#briefing-keywords')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-keyword]');
    if (!chip) return;
    const kw = chip.dataset.keyword;
    state.searchQuery = kw;
    const input = document.querySelector('#news-search-input');
    if (input) input.value = kw;
    renderNewsTabs();
    getNews(false);
    document.querySelector('#news-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // Bookmark button delegation
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-bookmark-idx]');
    if (!btn) return;
    const container = document.querySelector(btn.dataset.bookmarkTarget);
    const article = container?._articles?.[Number(btn.dataset.bookmarkIdx)];
    if (!article) return;
    toggleBookmark(article);
    const saved = isBookmarked(article.url);
    btn.classList.toggle('saved', saved);
    btn.textContent = saved ? '★' : '☆';
  });

  // Watchlist live symbol search, keyboard nav, selection & delete
  const watchInput = document.querySelector('#watch-symbol-input');
  const watchResults = document.querySelector('#watch-results');
  const watchWrap = document.querySelector('#watch-search-wrap');

  watchInput?.addEventListener('input', () => {
    clearTimeout(state.watchSearchTimer);
    const val = watchInput.value.trim();
    if (!val) {
      hideWatchSearchResults();
      return;
    }
    state.watchSearchTimer = setTimeout(() => runSymbolSearch(val), 240);
  });

  watchInput?.addEventListener('focus', () => {
    if (watchInput.value.trim() && state.watchSearchResults.length && watchResults) {
      watchResults.hidden = false;
    }
  });

  watchInput?.addEventListener('keydown', (e) => {
    if (!watchResults || watchResults.hidden || !state.watchSearchResults.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      state.watchSearchIndex = (state.watchSearchIndex + 1) % state.watchSearchResults.length;
      watchResults.querySelectorAll('.watch-result-item').forEach((el, idx) => {
        el.classList.toggle('active', idx === state.watchSearchIndex);
      });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const len = state.watchSearchResults.length;
      state.watchSearchIndex = state.watchSearchIndex <= 0 ? len - 1 : state.watchSearchIndex - 1;
      watchResults.querySelectorAll('.watch-result-item').forEach((el, idx) => {
        el.classList.toggle('active', idx === state.watchSearchIndex);
      });
    } else if (e.key === 'Escape') {
      hideWatchSearchResults();
    }
  });

  document.querySelector('#watch-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearTimeout(state.watchSearchTimer);
    const query = watchInput?.value.trim() || '';
    if (!query) {
      setWatchFeedback('검색할 종목명이나 티커를 입력해 주세요.', 'warn');
      return;
    }

    // Add only if the user explicitly highlighted an item with Arrow keys; otherwise show the search list to pick from
    if (watchResults && !watchResults.hidden && state.watchSearchIndex >= 0 && state.watchSearchResults[state.watchSearchIndex]) {
      const picked = state.watchSearchResults[state.watchSearchIndex];
      await addWatchlistSymbol(picked.symbol, picked.isDirect ? '' : picked.name);
      return;
    }

    await runSymbolSearch(query);
  });

  watchResults?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pick-idx]');
    if (!btn || btn.disabled) return;
    const item = state.watchSearchResults[Number(btn.dataset.pickIdx)];
    if (!item) return;
    addWatchlistSymbol(item.symbol, item.isDirect ? '' : item.name);
  });

  document.addEventListener('click', (e) => {
    if (watchWrap && !watchWrap.contains(e.target)) {
      hideWatchSearchResults();
    }
  });

  document.querySelector('#watch-presets')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-add-symbol]');
    if (!chip) return;
    addWatchlistSymbol(chip.dataset.addSymbol, chip.dataset.addName || '');
  });

  const watchlistEl = document.querySelector('#watchlist');
  let dragFromIdx = -1;
  let dragDropPosition = 'after';

  function clearDragHighlights() {
    watchlistEl?.querySelectorAll('li').forEach((el) => {
      el.classList.remove('dragging', 'drag-over-top', 'drag-over-bottom');
    });
  }

  watchlistEl?.addEventListener('click', (e) => {
    const moveBtn = e.target.closest('[data-move-idx]');
    if (moveBtn && !moveBtn.disabled) {
      const idx = Number(moveBtn.dataset.moveIdx);
      const dir = Number(moveBtn.dataset.moveDir);
      reorderWatchlist(idx, idx + dir);
      return;
    }

    const delBtn = e.target.closest('[data-remove-symbol]');
    if (!delBtn) return;
    removeWatchlistSymbol(delBtn.dataset.removeSymbol);
  });

  watchlistEl?.addEventListener('dragstart', (e) => {
    if (e.target.closest('button')) {
      e.preventDefault();
      return;
    }
    const li = e.target.closest('li[data-watch-idx]');
    if (!li) return;
    dragFromIdx = Number(li.dataset.watchIdx);
    li.classList.add('dragging');
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(dragFromIdx));
    }
  });

  watchlistEl?.addEventListener('dragover', (e) => {
    if (dragFromIdx < 0) return;
    const li = e.target.closest('li[data-watch-idx]');
    if (!li) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';

    const targetIdx = Number(li.dataset.watchIdx);
    watchlistEl.querySelectorAll('li').forEach((el) => {
      el.classList.remove('drag-over-top', 'drag-over-bottom');
    });
    if (targetIdx === dragFromIdx) return;

    const rect = li.getBoundingClientRect();
    const isTopHalf = e.clientY < rect.top + rect.height / 2;
    dragDropPosition = isTopHalf ? 'before' : 'after';
    li.classList.add(isTopHalf ? 'drag-over-top' : 'drag-over-bottom');
  });

  watchlistEl?.addEventListener('drop', (e) => {
    if (dragFromIdx < 0) return;
    const li = e.target.closest('li[data-watch-idx]');
    if (!li) return;
    e.preventDefault();

    const targetIdx = Number(li.dataset.watchIdx);
    let destIdx = dragDropPosition === 'before' ? targetIdx : targetIdx + 1;
    if (dragFromIdx < destIdx) destIdx -= 1;

    const from = dragFromIdx;
    dragFromIdx = -1;
    clearDragHighlights();
    reorderWatchlist(from, destIdx);
  });

  watchlistEl?.addEventListener('dragend', () => {
    dragFromIdx = -1;
    clearDragHighlights();
  });

  // Calendar filters
  document.querySelector('#event-filters')?.addEventListener('click', (e) => {
    const pill = e.target.closest('[data-event-filter]');
    if (!pill) return;
    state.eventFilter = pill.dataset.eventFilter;
    document.querySelectorAll('#event-filters .filter-pill').forEach((el) => {
      el.classList.toggle('active', el === pill);
    });
    renderEvents();
  });
}

function init() {
  applyPreferences();
  renderClocks();
  renderMarketShell();
  renderWatchlist();
  renderNewsTabs();
  bindEvents();

  state.clockTimer = setInterval(() => {
    renderClocks();
    updateCountdown();
  }, 30_000);

  if (location.protocol === 'file:') {
    document.querySelector('#stamp').textContent = '실시간 데이터는 start-dashboard.cmd로 실행하세요';
    document.querySelector('#refresh').disabled = true;
    document.querySelector('#briefing-headline').textContent = '실시간 시세·뉴스·AI 브리핑을 보려면 start-dashboard.cmd로 서버를 실행하세요.';
    return;
  }

  refreshAll(false);
  scheduleRefresh();
  scheduleWatchlistRefresh();
}

init();
