const state = {
  currencies: [],
  favourites: [],
  history: [],
  selectedPair: { from: 'INR', to: 'USD' },
  chartInstance: null,
};

const QUICK_PRESETS = [
  { from: 'INR', to: 'USD' },
  { from: 'INR', to: 'EUR' },
  { from: 'INR', to: 'GBP' },
  { from: 'USD', to: 'INR' },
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
    const aiDot = document.getElementById('ai-dot');
    const aiText = document.getElementById('ai-status-text');
    const aiModelBadge = document.getElementById('ai-model-badge');

    if (health.database === 'connected') {
      dot.classList.add('dot-ok');
      dbText.textContent = 'SQLite Connected';
    } else {
      dot.classList.remove('dot-ok');
      dbText.textContent = 'SQLite Unavailable';
    }
    cacheText.textContent = `10m Cache Hits: ${health.cache?.hits ?? 0}`;

    if (health.ai?.configured) {
      aiDot.classList.add('dot-ok');
      aiText.textContent = 'Gemini AI Ready';
    } else {
      aiDot.classList.remove('dot-ok');
      aiText.textContent = 'AI: Set GEMINI_API_KEY';
    }
    if (health.ai?.model) {
      aiModelBadge.textContent = health.ai.model;
    }
  } catch {
    // Non-blocking
  }
}

function updateInsightButtonLabel() {
  const from = document.getElementById('from-select').value || state.selectedPair.from;
  const to = document.getElementById('to-select').value || state.selectedPair.to;
  const btn = document.getElementById('ai-insight-btn');
  if (btn && !btn.disabled) {
    btn.textContent = `Analyze ${from} → ${to}`;
  }
}

function updateSaveFavButtonState() {
  const from = document.getElementById('from-select').value;
  const to = document.getElementById('to-select').value;
  const btn = document.getElementById('save-fav-btn');
  const exists = state.favourites.some((f) => f.from === from && f.to === to);
  btn.disabled = exists || from === to;
  btn.textContent = exists ? 'Saved Pair' : 'Save Favourite';
}

function renderConversionResult(data) {
  const box = document.getElementById('conversion-result');
  const badge = document.getElementById('result-cache-badge');

  document.getElementById('result-from').textContent = `${formatAmount(data.amount, 2)} ${data.from} =`;
  document.getElementById('result-to').textContent = `${formatAmount(data.converted_amount, 4)} ${data.to}`;

  const inverse = data.rate ? 1 / data.rate : 0;
  document.getElementById('result-meta').textContent =
    `1 ${data.from} = ${formatRate(data.rate)} ${data.to}  •  1 ${data.to} = ${formatRate(inverse)} ${data.from}  •  Rate date: ${data.date}`;

  badge.textContent = data.cached ? 'Cached (10m)' : 'Live Rate';
  badge.className = `badge ${data.cached ? 'badge-cache' : 'badge-live'}`;
  box.classList.remove('hidden');
}

async function runConversion({ save = true } = {}) {
  const from = document.getElementById('from-select').value;
  const to = document.getElementById('to-select').value;
  const amount = document.getElementById('amount-input').value;
  const errEl = document.getElementById('converter-error');
  const btn = document.getElementById('convert-btn');

  showAlert(errEl, '');
  btn.disabled = true;
  btn.textContent = 'Converting...';

  try {
    const params = new URLSearchParams({ from, to, amount, save: String(save) });
    const data = await apiRequest(`/api/convert?${params.toString()}`);
    renderConversionResult(data);
    state.selectedPair = { from: data.from, to: data.to };
    await Promise.all([
      loadChart(data.from, data.to),
      save ? loadHistory() : Promise.resolve(),
      refreshHealth(),
    ]);
    renderFavourites();
  } catch (err) {
    showAlert(errEl, err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Convert Now';
  }
}

async function loadChart(from, to) {
  state.selectedPair = { from, to };
  document.getElementById('chart-pair-title').textContent = `${from} → ${to}`;
  updateInsightButtonLabel();

  const stateEl = document.getElementById('chart-state');
  const errEl = document.getElementById('chart-error');
  const statsEl = document.getElementById('chart-stats');
  const deltaEl = document.getElementById('chart-delta-pill');
  const canvas = document.getElementById('rate-history-chart');

  showAlert(errEl, '');
  stateEl.textContent = 'Loading 30-day exchange rate history...';
  stateEl.classList.remove('hidden');
  canvas.classList.add('hidden');
  statsEl.classList.add('hidden');
  deltaEl.classList.add('hidden');

  try {
    const params = new URLSearchParams({ from, to, days: '30' });
    const data = await apiRequest(`/api/rates/history?${params.toString()}`);

    document.getElementById('chart-date-range').textContent = `${data.start_date} to ${data.end_date}`;
    const stats = data.stats || {};
    if (stats.min !== null && stats.min !== undefined) {
      document.getElementById('stat-min').textContent = formatRate(stats.min);
      document.getElementById('stat-max').textContent = formatRate(stats.max);
      document.getElementById('stat-avg').textContent = formatRate(stats.average);
      document.getElementById('stat-latest').textContent = formatRate(stats.latest);
      statsEl.classList.remove('hidden');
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

    if (state.chartInstance) {
      state.chartInstance.destroy();
    }

    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, 0, 220);
    gradient.addColorStop(0, 'rgba(15, 118, 110, 0.25)');
    gradient.addColorStop(1, 'rgba(15, 118, 110, 0.01)');

    state.chartInstance = new window.Chart(ctx, {
      type: 'line',
      data: {
        labels: series.map((pt) => formatShortDate(pt.date)),
        datasets: [
          {
            label: `${from} to ${to}`,
            data: series.map((pt) => pt.rate),
            borderColor: '#0f766e',
            backgroundColor: gradient,
            borderWidth: 2.5,
            pointRadius: 2,
            pointHoverRadius: 5,
            pointBackgroundColor: '#0f766e',
            fill: true,
            tension: 0.28,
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
            padding: 10,
            callbacks: {
              title: (items) => {
                const idx = items?.[0]?.dataIndex;
                return idx !== undefined && series[idx] ? series[idx].date : '';
              },
              label: (context) => ` 1 ${from} = ${formatRate(context.parsed.y)} ${to}`,
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { maxTicksLimit: 7, color: '#64748b', font: { size: 11 } },
          },
          y: {
            grid: { color: '#f1f5f9' },
            ticks: {
              color: '#64748b',
              font: { family: 'JetBrains Mono, monospace', size: 11 },
              callback: (val) => formatRate(Number(val)),
            },
          },
        },
      },
    });
  } catch (err) {
    stateEl.classList.add('hidden');
    showAlert(errEl, err.message);
  }
}

function renderFavourites() {
  const container = document.getElementById('favourites-container');
  container.innerHTML = '';

  if (!state.favourites.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';

    const msg = document.createElement('p');
    msg.textContent = 'No favourite pairs saved yet. Add a pair above or try a quick preset:';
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
      loadChart(pair.from, pair.to);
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
    hintSpan.textContent = isActive ? 'Viewing 30D Chart' : 'View 30D Chart';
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
    p.textContent = 'No conversions recorded yet. Convert an amount above to start tracking your history.';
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
      updateSaveFavButtonState();
      runConversion({ save: false });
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

async function bootstrap() {
  const globalAlert = document.getElementById('global-alert');
  const fromSelect = document.getElementById('from-select');
  const toSelect = document.getElementById('to-select');
  const favFromSelect = document.getElementById('fav-from-select');
  const favToSelect = document.getElementById('fav-to-select');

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

  document.getElementById('converter-form').addEventListener('submit', (e) => {
    e.preventDefault();
    runConversion({ save: true });
  });

  fromSelect.addEventListener('change', () => {
    updateSaveFavButtonState();
    updateInsightButtonLabel();
  });
  toSelect.addEventListener('change', () => {
    updateSaveFavButtonState();
    updateInsightButtonLabel();
  });

  document.getElementById('swap-btn').addEventListener('click', () => {
    const currentFrom = fromSelect.value;
    const currentTo = toSelect.value;
    fromSelect.value = currentTo;
    toSelect.value = currentFrom;
    updateSaveFavButtonState();
    updateInsightButtonLabel();
    loadChart(currentTo, currentFrom);
    renderFavourites();
  });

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
  });

  document.getElementById('clear-history-btn').addEventListener('click', async () => {
    await apiRequest('/api/history', { method: 'DELETE' });
    state.history = [];
    renderHistory();
  });

  document.getElementById('ai-insight-btn').addEventListener('click', runRateInsight);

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
    runConversion({ save: false }),
    loadFavourites(),
    loadHistory(),
    refreshHealth(),
  ]);
}

async function runRateInsight() {
  const from = document.getElementById('from-select').value;
  const to = document.getElementById('to-select').value;
  const amount = document.getElementById('amount-input').value || '1000';
  const btn = document.getElementById('ai-insight-btn');
  const errEl = document.getElementById('ai-insight-error');
  const emptyEl = document.getElementById('ai-insight-empty');
  const resultEl = document.getElementById('ai-insight-result');

  showAlert(errEl, '');
  btn.disabled = true;
  btn.textContent = 'Analyzing...';

  try {
    const params = new URLSearchParams({ from, to, amount, days: '30' });
    const data = await apiRequest(`/api/ai/insights?${params.toString()}`);

    emptyEl.classList.add('hidden');
    resultEl.classList.remove('hidden');

    const signalEl = document.getElementById('ai-timing-badge');
    signalEl.textContent = data.timing_signal.replaceAll('_', ' ');
    signalEl.className = `signal-pill signal-${data.timing_signal.toLowerCase()}`;

    const volEl = document.getElementById('ai-volatility-badge');
    volEl.textContent = `${data.volatility_label} VOLATILITY`;

    const cacheEl = document.getElementById('ai-insight-cache');
    cacheEl.classList.toggle('hidden', !data.cached);

    document.getElementById('ai-insight-headline').textContent = data.headline;
    document.getElementById('ai-insight-summary').textContent = data.summary;

    const m = data.metrics || {};
    document.getElementById('ai-metric-percentile').textContent =
      m.percentile_in_range !== null && m.percentile_in_range !== undefined
        ? `${m.percentile_in_range}%`
        : '—';
    const vsAvg = m.vs_average_percent;
    document.getElementById('ai-metric-vs-avg').textContent =
      vsAvg !== null && vsAvg !== undefined ? `${vsAvg >= 0 ? '+' : ''}${vsAvg}%` : '—';
    document.getElementById('ai-metric-vol').textContent =
      m.daily_volatility_percent !== null && m.daily_volatility_percent !== undefined
        ? `${m.daily_volatility_percent}%`
        : '—';
    document.getElementById('ai-metric-momentum').textContent = m.recent_momentum || 'FLAT';

    const driversList = document.getElementById('ai-insight-drivers');
    driversList.innerHTML = '';
    for (const driver of data.key_drivers || []) {
      const li = document.createElement('li');
      li.textContent = driver;
      driversList.appendChild(li);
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

async function runAskCopilot() {
  const inputEl = document.getElementById('ai-ask-input');
  const btn = document.getElementById('ai-ask-btn');
  const errEl = document.getElementById('ai-ask-error');
  const resultEl = document.getElementById('ai-ask-result');
  const question = inputEl.value.trim();

  if (!question) {
    showAlert(errEl, 'Please type a question or click one of the prompt chips above.');
    return;
  }

  showAlert(errEl, '');
  btn.disabled = true;
  btn.textContent = 'Thinking...';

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
      ? `Grounded in: ${data.grounded_sources.join(' • ')}`
      : '';
    refreshHealth();
  } catch (err) {
    showAlert(errEl, err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Ask Gemini';
  }
}

document.addEventListener('DOMContentLoaded', bootstrap);
