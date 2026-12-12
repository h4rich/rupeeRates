const state = {
  currencies: [],
  favourites: [],
  history: [],
  selectedPair: { from: 'INR', to: 'USD' },
  selectedDays: 30,
  chartInstance: null,
  lastChartData: null,
  lastConversion: null,
  lastCalculation: null,
  previewTimer: null,
};

const QUICK_PRESETS = [
  { from: 'INR', to: 'USD' },
  { from: 'INR', to: 'EUR' },
  { from: 'INR', to: 'GBP' },
  { from: 'USD', to: 'INR' },
];

const DEFAULT_TICKER_PAIRS = [
  { from: 'INR', to: 'USD' },
  { from: 'INR', to: 'EUR' },
  { from: 'INR', to: 'GBP' },
  { from: 'USD', to: 'INR' },
  { from: 'EUR', to: 'USD' },
];

async function apiRequest(path, options = {}) {
  let response;
  try {
    response = await fetch(path, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
    });
  } catch {
    throw new Error('Unable to reach the RupeeRates API server.');
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Unexpected response from server (HTTP ${response.status}).`);
  }

  if (!response.ok || !payload?.success) {
    throw new Error(payload?.error?.message || `Request failed (${response.status}).`);
  }

  return payload.data;
}

function showToast(message) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 2500);
}

function getCssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('rupeerates_theme', theme);
  const icon = document.getElementById('theme-icon');
  if (icon) {
    icon.textContent = theme === 'dark' ? '☀️' : '🌙';
  }
  if (state.lastChartData) {
    renderChartCanvas(state.lastChartData);
  }
}

function initTheme() {
  const saved = localStorage.getItem('rupeerates_theme');
  applyTheme(saved === 'dark' ? 'dark' : 'light');
}

function formatAmount(value, maxDecimals = 4) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: value < 1 ? 6 : maxDecimals,
  }).format(value);
}

function formatRate(rate) {
  if (typeof rate !== 'number' || !Number.isFinite(rate)) return '—';
  if (rate >= 100) return rate.toFixed(2);
  if (rate >= 1) return rate.toFixed(4);
  return rate.toFixed(6);
}

function formatSignedDelta(value, currency) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const sign = value >= 0 ? '+' : '';
  return `${sign}${formatAmount(value, 2)} ${currency}`;
}

function formatShortDate(isoDate) {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function formatTimestamp(iso) {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString('en-IN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function showAlert(el, message) {
  if (!message) {
    el.textContent = '';
    el.classList.add('hidden');
  } else {
    el.textContent = message;
    el.classList.remove('hidden');
  }
}

function populateSelect(selectEl, currencies, defaultCode, includeNames = true) {
  selectEl.innerHTML = '';
  if (!currencies.length) {
    const opt = document.createElement('option');
    opt.value = defaultCode;
    opt.textContent = defaultCode;
    selectEl.appendChild(opt);
    return;
  }

  for (const item of currencies) {
    const opt = document.createElement('option');
    opt.value = item.code;
    opt.textContent = includeNames ? `${item.code} — ${item.name}` : item.code;
    if (item.code === defaultCode) opt.selected = true;
    selectEl.appendChild(opt);
  }
}

async function refreshHealth() {
  try {
    const health = await apiRequest('/api/health');
    const dot = document.getElementById('db-dot');
    const dbText = document.getElementById('db-status-text');
    const cacheText = document.getElementById('cache-hits-text');

    if (health.database === 'connected') {
      dot.classList.add('dot-ok');
      dbText.textContent = 'SQLite Ready';
    } else {
      dot.classList.remove('dot-ok');
      dbText.textContent = 'SQLite Off';
    }
    cacheText.textContent = `10m Cache Hits: ${health.cache?.hits ?? 0}`;
  } catch {
    // Non-blocking
  }
}

function updateInsightButtonLabel() {
  const from = document.getElementById('from-select').value || state.selectedPair.from;
  const to = document.getElementById('to-select').value || state.selectedPair.to;
  const btn = document.getElementById('ai-insight-btn');
  if (btn && !btn.disabled) {
    btn.textContent = `Check if today's ${from} → ${to} rate is good`;
  }
  const codePill = document.getElementById('amount-code-pill');
  if (codePill) {
    codePill.textContent = from;
  }
}

function updateSaveFavButtonState() {
  const from = document.getElementById('from-select').value;
  const to = document.getElementById('to-select').value;
  const btn = document.getElementById('save-fav-btn');
  const exists = state.favourites.some((f) => f.from === from && f.to === to);
  btn.disabled = exists || from === to;
  btn.textContent = exists ? 'Saved' : 'Save Pair';
}

function syncAmountChipActive(amountVal) {
  const num = Number(amountVal);
  for (const chip of document.querySelectorAll('.amt-chip')) {
    chip.classList.toggle('active', Number(chip.dataset.amount) === num);
  }
}

function renderConversionResult(data) {
  state.lastConversion = data;
  const box = document.getElementById('conversion-result');
  const badge = document.getElementById('result-cache-badge');

  document.getElementById('result-from').textContent = `${formatAmount(data.amount, 2)} ${data.from} =`;
  document.getElementById('result-to').textContent = `${formatAmount(data.converted_amount, 4)} ${data.to}`;

  const inverse = data.rate ? 1 / data.rate : 0;
  document.getElementById('result-meta').textContent =
    `1 ${data.from} = ${formatRate(data.rate)} ${data.to}  •  1 ${data.to} = ${formatRate(inverse)} ${data.from}  •  Date: ${data.date}`;

  badge.textContent = data.cached ? 'Cached (10m)' : 'Live Rate';
  badge.className = `badge ${data.cached ? 'badge-cache' : 'badge-live'}`;
  box.classList.remove('hidden');

  document.getElementById('ai-insight-result').classList.add('hidden');
  showAlert(document.getElementById('ai-insight-error'), '');
}

async function runConversion({ save = true, refreshTrend = true } = {}) {
  const from = document.getElementById('from-select').value;
  const to = document.getElementById('to-select').value;
  const amount = document.getElementById('amount-input').value;
  const errEl = document.getElementById('converter-error');
  const btn = document.getElementById('convert-btn');

  showAlert(errEl, '');
  if (save) {
    btn.disabled = true;
    btn.textContent = 'Saving...';
  }

  try {
    const params = new URLSearchParams({ from, to, amount, save: String(save) });
    const data = await apiRequest(`/api/convert?${params.toString()}`);
    renderConversionResult(data);
    const pairChanged =
      state.selectedPair.from !== data.from || state.selectedPair.to !== data.to;
    state.selectedPair = { from: data.from, to: data.to };

    const tasks = [refreshHealth()];
    if (refreshTrend && pairChanged) {
      tasks.push(loadChart(data.from, data.to, state.selectedDays));
    }
    if (save) {
      tasks.push(loadHistory());
      showToast(`Saved ${formatAmount(data.amount, 2)} ${data.from} → ${data.to}`);
    }
    await Promise.all(tasks);
    renderFavourites();
  } catch (err) {
    showAlert(errEl, err.message);
  } finally {
    if (save) {
      btn.disabled = false;
      btn.textContent = 'Convert & Save';
    }
  }
}

function scheduleLivePreview() {
  clearTimeout(state.previewTimer);
  const amount = document.getElementById('amount-input').value;
  syncAmountChipActive(amount);
  state.previewTimer = setTimeout(() => {
    runConversion({ save: false, refreshTrend: true });
  }, 260);
}

function renderChartCanvas(data) {
  const canvas = document.getElementById('rate-history-chart');
  const series = data.series || [];
  if (!series.length) return;

  if (state.chartInstance) {
    state.chartInstance.destroy();
  }

  const ctx = canvas.getContext('2d');
  const lineColor = getCssVar('--chart-line') || '#0f766e';
  const gridColor = getCssVar('--chart-grid') || '#f1f5f9';
  const tickColor = getCssVar('--chart-tick') || '#6b7280';

  const gradient = ctx.createLinearGradient(0, 0, 0, 225);
  gradient.addColorStop(0, getCssVar('--chart-fill-top') || 'rgba(15, 118, 110, 0.18)');
  gradient.addColorStop(1, getCssVar('--chart-fill-bottom') || 'rgba(15, 118, 110, 0)');

  state.chartInstance = new window.Chart(ctx, {
    type: 'line',
    data: {
      labels: series.map((pt) => formatShortDate(pt.date)),
      datasets: [
        {
          label: `${data.from} to ${data.to}`,
          data: series.map((pt) => pt.rate),
          borderColor: lineColor,
          backgroundColor: gradient,
          borderWidth: 2.2,
          pointRadius: series.length > 40 ? 0 : 2,
          pointHoverRadius: 5,
          pointBackgroundColor: lineColor,
          fill: true,
          tension: 0.25,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#0f172a',
          titleColor: '#f8fafc',
          bodyColor: '#e2e8f0',
          padding: 10,
          callbacks: {
            title: (items) => {
              const idx = items?.[0]?.dataIndex;
              return idx !== undefined && series[idx] ? series[idx].date : '';
            },
            label: (context) => ` 1 ${data.from} = ${formatRate(context.parsed.y)} ${data.to}`,
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { maxTicksLimit: 7, color: tickColor, font: { size: 11 } },
        },
        y: {
          grid: { color: gridColor },
          ticks: {
            color: tickColor,
            font: { family: 'JetBrains Mono, monospace', size: 11 },
            callback: (val) => formatRate(Number(val)),
          },
        },
      },
    },
  });
}

async function loadChart(from, to, days = state.selectedDays) {
  state.selectedPair = { from, to };
  state.selectedDays = days;
  document.getElementById('chart-pair-title').textContent = `${from} → ${to}`;
  updateInsightButtonLabel();

  for (const btn of document.querySelectorAll('.tf-btn')) {
    btn.classList.toggle('active', Number(btn.dataset.days) === days);
  }

  document.getElementById('stat-low-label').textContent = `${days}D Low`;
  document.getElementById('stat-high-label').textContent = `${days}D High`;
  document.getElementById('stat-avg-label').textContent = `${days}D Avg`;

  const stateEl = document.getElementById('chart-state');
  const errEl = document.getElementById('chart-error');
  const statsEl = document.getElementById('chart-stats');
  const gaugeEl = document.getElementById('range-gauge-wrap');
  const deltaEl = document.getElementById('chart-delta-pill');
  const canvas = document.getElementById('rate-history-chart');

  showAlert(errEl, '');
  stateEl.textContent = 'Loading exchange rate history...';
  stateEl.classList.remove('hidden');
  canvas.classList.add('hidden');
  statsEl.classList.add('hidden');
  gaugeEl.classList.add('hidden');
  deltaEl.classList.add('hidden');

  try {
    const params = new URLSearchParams({ from, to, days: String(days) });
    const data = await apiRequest(`/api/rates/history?${params.toString()}`);
    state.lastChartData = data;

    document.getElementById('chart-date-range').textContent = `${data.start_date} to ${data.end_date}`;
    const stats = data.stats || {};
    if (stats.min !== null && stats.min !== undefined) {
      document.getElementById('stat-min').textContent = formatRate(stats.min);
      document.getElementById('stat-max').textContent = formatRate(stats.max);
      document.getElementById('stat-avg').textContent = formatRate(stats.average);
      document.getElementById('stat-latest').textContent = formatRate(stats.latest);
      statsEl.classList.remove('hidden');

      const span = stats.max - stats.min;
      const pct = span > 0 ? Math.max(0, Math.min(100, ((stats.latest - stats.min) / span) * 100)) : 50;
      document.getElementById('range-fill').style.width = `${pct.toFixed(1)}%`;
      document.getElementById('range-marker').style.left = `${pct.toFixed(1)}%`;
      document.getElementById('range-gauge-pct').textContent = `Position: ${pct.toFixed(0)}%`;
      gaugeEl.classList.remove('hidden');
    }

    if (typeof stats.change_percent === 'number') {
      const positive = stats.change_percent >= 0;
      deltaEl.textContent = `${positive ? '+' : ''}${stats.change_percent}%`;
      deltaEl.className = `delta-pill mono ${positive ? 'delta-up' : 'delta-down'}`;
    }

    const series = data.series || [];
    if (!series.length) {
      stateEl.textContent = 'No historical data available for this pair.';
      return;
    }

    stateEl.classList.add('hidden');
    canvas.classList.remove('hidden');
    renderChartCanvas(data);
  } catch (err) {
    stateEl.classList.add('hidden');
    showAlert(errEl, err.message);
  }
}

async function refreshTicker() {
  const container = document.getElementById('live-ticker-list');
  if (!container) return;

  const pairs = state.favourites.length
    ? state.favourites.slice(0, 6).map((f) => ({ from: f.from, to: f.to, rate: f.rate }))
    : DEFAULT_TICKER_PAIRS;

  try {
    const items = await Promise.all(
      pairs.map(async (p) => {
        if (typeof p.rate === 'number') return p;
        try {
          const data = await apiRequest(`/api/rates/latest?from=${p.from}&to=${p.to}`);
          return { from: data.from, to: data.to, rate: data.rate };
        } catch {
          return { from: p.from, to: p.to, rate: null };
        }
      })
    );

    container.innerHTML = '';
    for (const item of items) {
      if (item.rate === null) continue;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'ticker-chip mono';
      chip.innerHTML = `<span>${item.from}/${item.to}</span> <strong>${formatRate(item.rate)}</strong>`;
      chip.addEventListener('click', () => {
        document.getElementById('from-select').value = item.from;
        document.getElementById('to-select').value = item.to;
        updateSaveFavButtonState();
        updateInsightButtonLabel();
        runConversion({ save: false, refreshTrend: false });
        loadChart(item.from, item.to, state.selectedDays);
        renderFavourites();
      });
      container.appendChild(chip);
    }
  } catch {
    // Non-blocking
  }
}

function renderFavourites() {
  const container = document.getElementById('favourites-container');
  container.innerHTML = '';

  if (!state.favourites.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';

    const msg = document.createElement('p');
    msg.textContent = 'No saved pairs yet. Add one above or pick a popular pair:';
    empty.appendChild(msg);

    const presetRow = document.createElement('div');
    presetRow.className = 'preset-row';
    for (const preset of QUICK_PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-chip';
      btn.textContent = `+ ${preset.from} → ${preset.to}`;
      btn.addEventListener('click', () => addFavouritePair(preset.from, preset.to));
      presetRow.appendChild(btn);
    }
    empty.appendChild(presetRow);
    container.appendChild(empty);
    updateSaveFavButtonState();
    return;
  }

  const grid = document.createElement('div');
  grid.className = 'favourites-grid';

  for (const pair of state.favourites) {
    const isActive =
      state.selectedPair.from === pair.from && state.selectedPair.to === pair.to;

    const card = document.createElement('article');
    card.className = `fav-card ${isActive ? 'fav-card-active' : ''}`;
    card.tabIndex = 0;

    card.addEventListener('click', () => {
      document.getElementById('from-select').value = pair.from;
      document.getElementById('to-select').value = pair.to;
      updateSaveFavButtonState();
      updateInsightButtonLabel();
      runConversion({ save: false, refreshTrend: false });
      loadChart(pair.from, pair.to, state.selectedDays);
      renderFavourites();
    });

    const top = document.createElement('div');
    top.className = 'fav-card-top';

    const title = document.createElement('span');
    title.className = 'fav-pair-title';
    title.textContent = `${pair.from} → ${pair.to}`;
    top.appendChild(title);

    const actions = document.createElement('div');
    actions.className = 'fav-card-actions';

    const badge = document.createElement('span');
    badge.className = `badge badge-xs ${pair.cached ? 'badge-cache' : 'badge-live'}`;
    badge.textContent = pair.cached ? 'Cached' : 'Live';
    actions.appendChild(badge);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'delete-btn';
    delBtn.title = `Remove ${pair.from} to ${pair.to}`;
    delBtn.textContent = '✕';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteFavouritePair(pair.id);
    });
    actions.appendChild(delBtn);

    top.appendChild(actions);
    card.appendChild(top);

    const rateDiv = document.createElement('div');
    if (pair.rate !== null && pair.rate !== undefined) {
      rateDiv.className = 'fav-rate mono';
      rateDiv.innerHTML = `1 ${pair.from} = <strong>${formatRate(pair.rate)}</strong> ${pair.to}`;
    } else {
      rateDiv.className = 'fav-rate-error';
      rateDiv.textContent = pair.rate_error || 'Live rate unavailable';
    }
    card.appendChild(rateDiv);

    const footer = document.createElement('div');
    footer.className = 'fav-card-footer';

    const dateSpan = document.createElement('span');
    dateSpan.textContent = pair.date ? `As of ${pair.date}` : '—';
    footer.appendChild(dateSpan);

    const hintSpan = document.createElement('span');
    hintSpan.className = 'fav-chart-hint';
    hintSpan.textContent = isActive ? 'Viewing chart' : 'View chart';
    footer.appendChild(hintSpan);

    card.appendChild(footer);
    grid.appendChild(card);
  }

  container.appendChild(grid);
  updateSaveFavButtonState();
}

async function loadFavourites() {
  const errEl = document.getElementById('fav-error');
  showAlert(errEl, '');
  try {
    const data = await apiRequest('/api/favourites');
    state.favourites = data.favourites || [];
    renderFavourites();
    refreshTicker();
  } catch (err) {
    showAlert(errEl, err.message);
  }
}

async function addFavouritePair(from, to) {
  const errEl = document.getElementById('fav-error');
  showAlert(errEl, '');
  try {
    await apiRequest('/api/favourites', {
      method: 'POST',
      body: JSON.stringify({ from, to }),
    });
    showToast(`Saved ${from} → ${to}`);
    await Promise.all([loadFavourites(), refreshHealth()]);
  } catch (err) {
    showAlert(errEl, err.message);
  }
}

async function deleteFavouritePair(id) {
  const errEl = document.getElementById('fav-error');
  showAlert(errEl, '');
  try {
    await apiRequest(`/api/favourites/${id}`, { method: 'DELETE' });
    state.favourites = state.favourites.filter((f) => f.id !== id);
    renderFavourites();
    refreshTicker();
    showToast('Removed saved pair');
  } catch (err) {
    showAlert(errEl, err.message);
  }
}

function renderHistory() {
  const container = document.getElementById('history-container');
  const clearBtn = document.getElementById('clear-history-btn');
  container.innerHTML = '';

  if (!state.history.length) {
    clearBtn.classList.add('hidden');
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    const p = document.createElement('p');
    p.textContent = 'No conversions recorded yet. Click "Convert & Save" above to record your first conversion.';
    empty.appendChild(p);
    container.appendChild(empty);
    return;
  }

  clearBtn.classList.remove('hidden');

  const wrap = document.createElement('div');
  wrap.className = 'table-wrap';

  const table = document.createElement('table');
  table.className = 'history-table';
  table.innerHTML = `
    <thead>
      <tr>
        <th>Conversion</th>
        <th>Rate</th>
        <th>Source</th>
        <th>Date</th>
      </tr>
    </thead>
    <tbody></tbody>
  `;

  const tbody = table.querySelector('tbody');
  for (const item of state.history) {
    const tr = document.createElement('tr');
    tr.className = 'history-row';
    tr.title = 'Click to load this conversion';

    tr.innerHTML = `
      <td class="mono history-cell-main" data-label="Conversion">
        <strong>${formatAmount(item.amount, 2)}</strong> ${item.from}
        <span class="arrow-sep">→</span>
        <strong class="converted-val">${formatAmount(item.converted_amount, 4)}</strong> ${item.to}
      </td>
      <td class="mono muted" data-label="Rate">1 ${item.from} = ${formatRate(item.rate)} ${item.to}</td>
      <td data-label="Source">
        <span class="badge badge-xs ${item.cached ? 'badge-cache' : 'badge-live'}">
          ${item.cached ? 'Cached' : 'Live'}
        </span>
      </td>
      <td class="muted" data-label="Date">${formatTimestamp(item.created_at)}</td>
    `;

    tr.addEventListener('click', () => {
      document.getElementById('from-select').value = item.from;
      document.getElementById('to-select').value = item.to;
      document.getElementById('amount-input').value = item.amount;
      syncAmountChipActive(item.amount);
      updateSaveFavButtonState();
      updateInsightButtonLabel();
      runConversion({ save: false, refreshTrend: false });
      loadChart(item.from, item.to, state.selectedDays);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    tbody.appendChild(tr);
  }

  wrap.appendChild(table);
  container.appendChild(wrap);
}

async function loadHistory() {
  try {
    const data = await apiRequest('/api/history');
    state.history = data.history || [];
    renderHistory();
  } catch {
    // Non-blocking
  }
}

async function runRateInsight() {
  const from = document.getElementById('from-select').value;
  const to = document.getElementById('to-select').value;
  const amount = document.getElementById('amount-input').value || '1000';
  const btn = document.getElementById('ai-insight-btn');
  const errEl = document.getElementById('ai-insight-error');
  const resultEl = document.getElementById('ai-insight-result');

  showAlert(errEl, '');
  btn.disabled = true;
  btn.textContent = 'Checking 30D rate context...';

  try {
    const params = new URLSearchParams({
      from,
      to,
      amount,
      days: String(state.selectedDays || 30),
    });
    const data = await apiRequest(`/api/ai/insights?${params.toString()}`);

    resultEl.classList.remove('hidden');

    const signalEl = document.getElementById('ai-timing-badge');
    signalEl.textContent = data.timing_signal.replaceAll('_', ' ');
    signalEl.className = `signal-pill signal-${data.timing_signal.toLowerCase()}`;

    document.getElementById('ai-volatility-badge').textContent = `${data.volatility_label} volatility`;
    document.getElementById('ai-insight-cache').classList.toggle('hidden', !data.cached);

    document.getElementById('ai-insight-headline').textContent = data.headline;
    document.getElementById('ai-insight-summary').textContent = data.summary;

    const impactStrip = document.getElementById('ai-impact-strip');
    const imp = data.impact;
    if (imp && imp.diff_vs_low !== null && imp.diff_vs_avg !== null && imp.diff_vs_high !== null) {
      impactStrip.textContent =
        `Vs 30D Low: ${formatSignedDelta(imp.diff_vs_low, data.to)}  •  ` +
        `Vs 30D Avg: ${formatSignedDelta(imp.diff_vs_avg, data.to)}  •  ` +
        `Vs 30D High: ${formatSignedDelta(imp.diff_vs_high, data.to)}`;
      impactStrip.classList.remove('hidden');
    } else {
      impactStrip.classList.add('hidden');
    }

    document.getElementById('ai-insight-tip').textContent = data.action_tip;
    document.getElementById('ai-insight-disclaimer').textContent = data.disclaimer;
    refreshHealth();
  } catch (err) {
    showAlert(errEl, err.message);
  } finally {
    btn.disabled = false;
    updateInsightButtonLabel();
  }
}

async function runCalculateBasket() {
  const inputEl = document.getElementById('ai-calc-input');
  const targetEl = document.getElementById('ai-calc-target');
  const btn = document.getElementById('ai-calc-btn');
  const errEl = document.getElementById('ai-calc-error');
  const resultEl = document.getElementById('ai-calc-result');
  const text = inputEl.value.trim();

  if (!text) {
    showAlert(errEl, 'Enter expenses or invoice amounts in mixed currencies, or pick an example below.');
    return;
  }

  showAlert(errEl, '');
  btn.disabled = true;
  btn.textContent = 'Calculating...';

  try {
    const data = await apiRequest('/api/ai/calculate', {
      method: 'POST',
      body: JSON.stringify({ text, target_currency: targetEl.value }),
    });

    state.lastCalculation = data;
    const tbody = document.getElementById('ai-calc-tbody');
    tbody.innerHTML = '';

    for (const item of data.items || []) {
      const tr = document.createElement('tr');

      const tdLabel = document.createElement('td');
      tdLabel.textContent = item.label;

      const tdOrig = document.createElement('td');
      tdOrig.className = 'mono';
      tdOrig.textContent = `${formatAmount(item.amount, 2)} ${item.from}`;

      const tdRate = document.createElement('td');
      tdRate.className = 'mono muted';
      tdRate.textContent = `1 ${item.from} = ${formatRate(item.rate)} ${item.to}`;

      const tdConv = document.createElement('td');
      tdConv.className = 'mono converted-val';
      tdConv.innerHTML = `<strong>${formatAmount(item.converted_amount, 2)}</strong> ${item.to}`;

      tr.append(tdLabel, tdOrig, tdRate, tdConv);
      tbody.appendChild(tr);
    }

    document.getElementById('ai-calc-total').textContent =
      `${formatAmount(data.total_converted, 2)} ${data.target_currency}`;
    document.getElementById('ai-calc-summary').textContent = data.summary;

    resultEl.classList.remove('hidden');
    refreshHealth();
  } catch (err) {
    showAlert(errEl, err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Calculate Total';
  }
}

async function runAskCopilot() {
  const inputEl = document.getElementById('ai-ask-input');
  const btn = document.getElementById('ai-ask-btn');
  const errEl = document.getElementById('ai-ask-error');
  const resultEl = document.getElementById('ai-ask-result');
  const question = inputEl.value.trim();

  if (!question) {
    showAlert(errEl, 'Please type a question or pick one of the prompts below.');
    return;
  }

  showAlert(errEl, '');
  btn.disabled = true;
  btn.textContent = 'Checking...';

  try {
    const data = await apiRequest('/api/ai/ask', {
      method: 'POST',
      body: JSON.stringify({ question }),
    });

    resultEl.classList.remove('hidden');
    document.getElementById('ai-ask-intent').textContent = (data.intent || 'answer').toUpperCase();
    document.getElementById('ai-ask-cache').classList.toggle('hidden', !data.cached);
    document.getElementById('ai-ask-answer').textContent = data.answer;

    const convGrid = document.getElementById('ai-ask-conversions');
    convGrid.innerHTML = '';
    if (data.conversions && data.conversions.length) {
      convGrid.classList.remove('hidden');
      for (const c of data.conversions) {
        const chip = document.createElement('div');
        chip.className = 'ai-conv-chip mono';
        chip.textContent = `${formatAmount(c.amount, 2)} ${c.from} = ${formatAmount(c.converted_amount, 4)} ${c.to} (${formatRate(c.rate)})`;
        convGrid.appendChild(chip);
      }
    } else {
      convGrid.classList.add('hidden');
    }

    const sourcesEl = document.getElementById('ai-ask-sources');
    sourcesEl.textContent = data.grounded_sources?.length
      ? `Sources: ${data.grounded_sources.join(' • ')}`
      : '';
    refreshHealth();
  } catch (err) {
    showAlert(errEl, err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Ask';
  }
}

function switchAiTab(mode) {
  const calcTab = document.getElementById('tab-calc-btn');
  const askTab = document.getElementById('tab-ask-btn');
  const calcPanel = document.getElementById('panel-calc');
  const askPanel = document.getElementById('panel-ask');

  const isCalc = mode === 'calc';
  calcTab.classList.toggle('active', isCalc);
  askTab.classList.toggle('active', !isCalc);
  calcTab.setAttribute('aria-selected', String(isCalc));
  askTab.setAttribute('aria-selected', String(!isCalc));
  calcPanel.classList.toggle('hidden', !isCalc);
  askPanel.classList.toggle('hidden', isCalc);
}

async function bootstrap() {
  initTheme();

  const globalAlert = document.getElementById('global-alert');
  const fromSelect = document.getElementById('from-select');
  const toSelect = document.getElementById('to-select');
  const favFromSelect = document.getElementById('fav-from-select');
  const favToSelect = document.getElementById('fav-to-select');
  const calcTargetSelect = document.getElementById('ai-calc-target');
  const amountInput = document.getElementById('amount-input');

  document.getElementById('theme-toggle-btn').addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    applyTheme(next);
  });

  try {
    const currData = await apiRequest('/api/currencies');
    state.currencies = currData.currencies || [];
    showAlert(globalAlert, '');
  } catch (err) {
    showAlert(globalAlert, err.message);
  }

  populateSelect(fromSelect, state.currencies, 'INR', true);
  populateSelect(toSelect, state.currencies, 'USD', true);
  populateSelect(favFromSelect, state.currencies, 'INR', false);
  populateSelect(favToSelect, state.currencies, 'EUR', false);
  populateSelect(calcTargetSelect, state.currencies, 'INR', false);

  document.getElementById('converter-form').addEventListener('submit', (e) => {
    e.preventDefault();
    runConversion({ save: true, refreshTrend: true });
  });

  amountInput.addEventListener('input', scheduleLivePreview);

  for (const chip of document.querySelectorAll('.amt-chip')) {
    chip.addEventListener('click', () => {
      amountInput.value = chip.dataset.amount || '1000';
      syncAmountChipActive(amountInput.value);
      runConversion({ save: false, refreshTrend: false });
    });
  }

  fromSelect.addEventListener('change', () => {
    updateSaveFavButtonState();
    updateInsightButtonLabel();
    runConversion({ save: false, refreshTrend: true });
  });

  toSelect.addEventListener('change', () => {
    updateSaveFavButtonState();
    updateInsightButtonLabel();
    runConversion({ save: false, refreshTrend: true });
  });

  document.getElementById('swap-btn').addEventListener('click', () => {
    const currentFrom = fromSelect.value;
    const currentTo = toSelect.value;
    fromSelect.value = currentTo;
    toSelect.value = currentFrom;
    updateSaveFavButtonState();
    updateInsightButtonLabel();
    runConversion({ save: false, refreshTrend: false });
    loadChart(currentTo, currentFrom, state.selectedDays);
    renderFavourites();
  });

  document.getElementById('copy-result-btn').addEventListener('click', async () => {
    if (!state.lastConversion) return;
    const text = `${formatAmount(state.lastConversion.converted_amount, 4)} ${state.lastConversion.to}`;
    try {
      await navigator.clipboard.writeText(text);
      showToast(`Copied ${text}`);
    } catch {
      showToast('Copy unavailable in this browser');
    }
  });

  for (const tfBtn of document.querySelectorAll('.tf-btn')) {
    tfBtn.addEventListener('click', () => {
      const days = Number(tfBtn.dataset.days) || 30;
      loadChart(state.selectedPair.from, state.selectedPair.to, days);
    });
  }

  document.getElementById('save-fav-btn').addEventListener('click', () => {
    addFavouritePair(fromSelect.value, toSelect.value);
  });

  document.getElementById('add-fav-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('add-fav-btn');
    btn.disabled = true;
    try {
      await addFavouritePair(favFromSelect.value, favToSelect.value);
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('refresh-favs-btn').addEventListener('click', async () => {
    await Promise.all([loadFavourites(), refreshHealth()]);
    showToast('Saved rates refreshed');
  });

  document.getElementById('clear-history-btn').addEventListener('click', async () => {
    await apiRequest('/api/history', { method: 'DELETE' });
    state.history = [];
    renderHistory();
    showToast('History cleared');
  });

  document.getElementById('ai-insight-btn').addEventListener('click', runRateInsight);

  document.getElementById('tab-calc-btn').addEventListener('click', () => switchAiTab('calc'));
  document.getElementById('tab-ask-btn').addEventListener('click', () => switchAiTab('ask'));

  document.getElementById('ai-calc-form').addEventListener('submit', (e) => {
    e.preventDefault();
    runCalculateBasket();
  });

  for (const chip of document.querySelectorAll('.calc-chip')) {
    chip.addEventListener('click', () => {
      document.getElementById('ai-calc-input').value = chip.dataset.text || '';
      if (chip.dataset.target) {
        calcTargetSelect.value = chip.dataset.target;
      }
      runCalculateBasket();
    });
  }

  document.getElementById('ai-calc-copy-btn').addEventListener('click', async () => {
    if (!state.lastCalculation) return;
    const text = `${formatAmount(state.lastCalculation.total_converted, 2)} ${state.lastCalculation.target_currency}`;
    try {
      await navigator.clipboard.writeText(text);
      showToast(`Copied ${text}`);
    } catch {
      showToast('Copy unavailable in this browser');
    }
  });

  document.getElementById('ai-ask-form').addEventListener('submit', (e) => {
    e.preventDefault();
    runAskCopilot();
  });

  for (const chip of document.querySelectorAll('.ai-chip')) {
    chip.addEventListener('click', () => {
      document.getElementById('ai-ask-input').value = chip.dataset.prompt || '';
      runAskCopilot();
    });
  }

  updateInsightButtonLabel();

  await Promise.all([
    runConversion({ save: false, refreshTrend: false }),
    loadChart('INR', 'USD', 30),
    loadFavourites(),
    loadHistory(),
    refreshHealth(),
  ]);
  refreshTicker();
}

document.addEventListener('DOMContentLoaded', bootstrap);
