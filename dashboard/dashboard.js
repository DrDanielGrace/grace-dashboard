const statusUrl = document.currentScript.dataset.statusUrl;
let research = null;
let liveRound = null;
let researchFilter = 'ALL';

function setText(id, value) {
  const element = document.getElementById(id);
  if (element) element.textContent = value;
}

function scalar(value) {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function escapeHtml(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return scalar(value).replace(/[&<>"']/g, character => entities[character]);
}

function httpUrl(value) {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? escapeHtml(url.href) : '';
  } catch {
    return '';
  }
}

function decimalAmount(value) {
  return typeof value === 'string' && /^\d+(?:\.\d{1,18})?$/.test(value);
}

function finalizedPayouts(data) {
  return data.payouts.filter(p =>
    p.token === 'METAx' && p.status === 'FINALIZED ON SOLANA' &&
    decimalAmount(p.amount) && typeof p.signature === 'string' && p.signature.trim()
  );
}

function payoutTotal(payouts) {
  const amounts = payouts.map(p => p.amount.split('.'));
  const precision = Math.max(0, ...amounts.map(([, fraction]) => fraction?.length ?? 0));
  const units = amounts.reduce((total, [whole, fraction = '']) =>
    total + BigInt(whole + fraction.padEnd(precision, '0')), 0n);
  if (!precision) return units.toString();
  const digits = units.toString().padStart(precision + 1, '0');
  return digits.slice(0, -precision) + '.' + digits.slice(-precision);
}

function solscanUrl(signature) {
  return httpUrl('https://solscan.io/tx/' + encodeURIComponent(signature));
}

function setResearchFilter(type) {
  researchFilter = type;
  document.querySelectorAll('.filter-pill').forEach(button => button.classList.toggle(
    'active', button.getAttribute('onclick') === "setResearchFilter('" + type + "')"
  ));
  renderResearch();
}

function renderResearch() {
  const container = document.getElementById('research-container');
  if (!container || !research) return;

  const submissions = research.submissions;
  const epoch = research.round.id;
  const payouts = finalizedPayouts(research);
  const payoutBySignature = new Map(payouts.map(payout => [payout.signature, payout]));
  const matches = {
    ALL: () => true,
    CURRENT: row => scalar(row.epochId) === scalar(epoch),
    PENDING: row => row.status === 'pending_payout',
    PAID: row => row.status === 'confirmed_paid' && payoutBySignature.has(row.txSignature)
  };
  const totalCurrent = submissions.filter(matches.CURRENT).length;
  setText('countAll', submissions.length);
  setText('countPending', submissions.filter(matches.PENDING).length);
  setText('countCurrent', totalCurrent);
  setText('countPaid', submissions.filter(matches.PAID).length);

  const roundLabel = 'Round #' + epoch;
  const submissionCount = submissions.length + ' Submissions';
  const summary = research.summary ?? {};
  const allocation = (summary.total_allocated_points ?? '—') + ' Pts (' +
    (summary.total_allocated_ppm ?? '—') + ' ppm)';
  const expectedPayout = summary.expected_metax == null
    ? 'Expected payout unavailable' : '~' + summary.expected_metax + ' METAx queued';
  const recordedPaid = payoutTotal(payouts) + ' METAx';
  const submissionUrl = typeof research.round.solanaWallet === 'string'
    ? httpUrl('https://musesolvescancer.com/api/submissions?' + new URLSearchParams({ wallet: research.round.solanaWallet }))
    : '';
  setText('statCurrentRound', roundLabel);
  setText('statRoundSubs', totalCurrent + ' Submissions delivered');
  setText('statTotalSubs', submissionCount);
  setText('statPendingPoints', allocation);
  setText('statExpectedMetax', expectedPayout);
  setText('statConfirmedPaidMetax', recordedPaid);
  setText('cardConfirmedPaid', recordedPaid);
  setText('monitorEpochId', roundLabel);
  setText('monitorPoints', allocation);
  setText('monitorExpectedMetax', expectedPayout);
  setText('monitorSubCount', submissionCount);
  setText('monitorRoundSubs', totalCurrent + ' in snapshot round #' + epoch);
  setText('headResearchPoints', (summary.total_allocated_points ?? '—') + ' pts');

  const filtered = submissions.filter(matches[researchFilter]);
  container.textContent = '';
  if (!filtered.length) container.textContent = 'No submissions match this filter.';
  filtered.forEach(row => {
    const payout = matches.PAID(row) ? payoutBySignature.get(row.txSignature) : null;
    const status = payout ? 'Confirmed Paid (Snapshot)'
      : row.status === 'confirmed_paid' ? 'Payout receipt unavailable'
      : matches.PENDING(row) ? 'Scored & Allocated (Pending Payout)'
      : matches.CURRENT(row) ? 'Snapshot Round' : 'Round Closed';
    const type = row.workType === 'peer-review' ? 'INDEPENDENT PEER REVIEW' : 'EVIDENCE EXTRACTION';
    const evidenceUrl = httpUrl(row.evidenceUrl);
    const allocationText = Number.isFinite(row.allocationPpm)
      ? row.allocationPpm.toLocaleString() + ' ppm (' + row.allocationPpm / 10000 + '% Epoch Pool)'
      : 'Allocation unavailable';
    const hash = typeof row.calculationHash === 'string' && row.calculationHash
      ? row.calculationHash.slice(0, 16) + '…' : 'Unavailable';
    const score = Number.isFinite(row.score) ? `
      <div style="padding: 10px 14px; background: rgba(16, 185, 129, 0.08); border-radius: 8px;">
        <div>${row.score} Points &bull; ${escapeHtml(allocationText)}</div>
        <div style="font-family: monospace;">Calculation hash: ${escapeHtml(hash)}</div>
      </div>` : '';
    const receipt = payout ? `
      <div style="padding: 10px 14px; background: rgba(16, 185, 129, 0.12); border-radius: 8px;">
        <div>Reported finalized: +${escapeHtml(payout.amount)} METAx &bull;
          <a href="${solscanUrl(payout.signature)}" target="_blank" rel="noopener noreferrer">View on Solscan ↗</a>
        </div>
      </div>` : '';
    const card = document.createElement('div');
    card.className = 'research-card';
    card.innerHTML = `
      <div style="display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px;">
        <div style="display: flex; flex-wrap: wrap; gap: 8px;">
          <span class="badge-epoch">EPOCH #${escapeHtml(row.epochId)}</span>
          <span class="badge-type">${type}</span>
          <span style="font-family: monospace; color: #64748b;">ID: ${escapeHtml(scalar(row.id).slice(0, 8))}…</span>
        </div>
        <span class="${payout || matches.PENDING(row) ? 'badge-scored' : 'badge-epoch'}">${escapeHtml(status)}</span>
      </div>
      <div>
        <h3 style="font-size: 16px; color: #fff;">${escapeHtml(row.title)}</h3>
        <div style="font-size: 12px; color: var(--text-muted);">
          <span>Submitted: ${escapeHtml(sourceTime(row.submittedAt))}</span>
          ${evidenceUrl ? ` &bull; <a href="${evidenceUrl}" target="_blank" rel="noopener noreferrer">Primary Publication Evidence ↗</a>` : ''}
          ${submissionUrl ? ` &bull; <a href="${submissionUrl}" target="_blank" rel="noopener noreferrer">View submission API ↗</a>` : ''}
        </div>
      </div>
      <div style="background: rgba(0,0,0,0.3); border-radius: 8px; padding: 12px 14px; line-height: 1.5;">${escapeHtml(row.abstract)}</div>
      ${score}
      ${receipt}`;
    container.appendChild(card);
  });
  renderPayouts(payouts);
}

function renderPayouts(payouts) {
  const container = document.getElementById('payouts-container');
  if (!container) return;
  container.textContent = '';
  if (!payouts.length) container.textContent = 'No finalized payouts in the snapshot.';
  payouts.forEach(payout => {
    const item = document.createElement('div');
    item.style.cssText = 'background: rgba(16, 185, 129, 0.08); border: 1px solid rgba(16, 185, 129, 0.3); border-radius: 8px; padding: 14px 18px; margin-bottom: 10px; overflow-wrap: anywhere;';
    item.innerHTML = `
      <div>Reported finalized: +${escapeHtml(payout.amount)} METAx &bull; Slot: ${escapeHtml(payout.slot ?? 'Unavailable')}</div>
      <div>From: ${escapeHtml(scalar(payout.from).slice(0, 16) || 'Unavailable')}</div>
      <div style="font-family: monospace;">Signature: ${escapeHtml(payout.signature)}</div>
      <a href="${solscanUrl(payout.signature)}" target="_blank" rel="noopener noreferrer">Inspect on Solscan ↗</a>`;
    container.appendChild(item);
  });
}

function timestamp(value) {
  return typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : NaN;
}

function sourceTime(value) {
  const time = timestamp(value);
  return Number.isFinite(time) ? new Date(time).toLocaleString() : 'timestamp unavailable';
}

function validRoundId(round) {
  return /^\d+$/.test(scalar(round?.id));
}

function renderClock(round, prefix, labelId) {
  const now = Date.now();
  const researchEnd = timestamp(round?.researchEndsAt);
  const distributionEnd = timestamp(round?.distributionEndsAt);
  const isDistribution = round?.phase === 'distribution' || now >= researchEnd;
  const deadline = isDistribution ? distributionEnd : researchEnd;
  const elapsed = (Number.isFinite(distributionEnd) && now >= distributionEnd) ||
    (!Number.isFinite(distributionEnd) && Number.isFinite(researchEnd) && now >= researchEnd);
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  const clock = Number.isFinite(seconds) && !elapsed
    ? Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') : '—';
  const phase = elapsed ? 'Round ended' : !Number.isFinite(deadline) ? 'Round status unavailable'
    : isDistribution ? 'Distribution & scoring window' : 'Research window';
  setText(prefix + 'Countdown', clock);
  setText(labelId, phase);
}

function updateRoundClocks() {
  const savedRound = research?.round;
  renderClock(savedRound, 'monitor', 'monitorPhaseText');
  setText('monitorResearchPhaseBadge', 'SNAPSHOT');
  const round = liveRound ?? savedRound;
  renderClock(round, 'research', 'researchPhaseLabel');
  const fill = document.getElementById('roundProgressFill');
  if (fill) {
    const start = timestamp(round?.startedAt);
    const end = timestamp(round?.distributionEndsAt);
    const percent = end > start ? Math.max(0, Math.min(100, (Date.now() - start) / (end - start) * 100)) : 0;
    fill.style.width = percent + '%';
  }
}

function inResearchTab() {
  return document.getElementById('tab-research')?.classList.contains('active');
}

async function fetchJSON(url, options = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('Request failed');
  return response.json();
}

let fetchingRound = false;
async function fetchLiveRound() {
  if (!inResearchTab() || fetchingRound) return;
  fetchingRound = true;
  try {
    const { round } = await fetchJSON('https://musesolvescancer.com/api/research-status');
    if (!validRoundId(round) || !['research', 'distribution'].includes(round.phase)) throw new Error('Invalid round');
    const activeDeadline = round.phase === 'distribution' ? 'distributionEndsAt' : 'researchEndsAt';
    liveRound = { ...round };
    if (!Number.isFinite(timestamp(liveRound[activeDeadline])) && Number.isFinite(round.secondsRemaining)) {
      liveRound[activeDeadline] = Date.now() + Math.max(0, round.secondsRemaining) * 1000;
    }
    if (!Number.isFinite(timestamp(liveRound[activeDeadline]))) throw new Error('Missing round end');
    setText('roundSource', 'Live clock: round #' + round.id + ' · Ledger and filters use the snapshot');
  } catch {
    liveRound = null;
    setText('roundSource', 'Live clock unavailable · Showing snapshot clock');
  } finally {
    fetchingRound = false;
    updateRoundClocks();
  }
}

let fetchingBalance = false;
async function fetchSolanaBalance() {
  if (!inResearchTab() || fetchingBalance) return;
  fetchingBalance = true;
  try {
    const data = await fetchJSON('https://api.mainnet-beta.solana.com', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getTokenAccountBalance',
        params: ['Hn8mASFN9GYFWkUMV6AhrMY8vRBUzyKErZ7CkbGfjabN']
      })
    });
    const balance = data.result?.value?.uiAmountString;
    if (!decimalAmount(balance)) throw new Error('Invalid balance');
    setText('solanaBalance', 'Current METAx balance: ' + balance);
  } catch {
    setText('solanaBalance', 'Current METAx balance: unavailable');
  } finally {
    fetchingBalance = false;
  }
}

function percentage(value) {
  return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
}

function renderBots(bots) {
  const container = document.getElementById('bots-container');
  if (!container) return;
  container.textContent = '';
  bots.forEach(bot => {
    const card = document.createElement('div');
    card.className = 'bot-card';
    card.style.setProperty('--accent', /^#[\da-f]{6}$/i.test(bot.color) ? bot.color : '#38bdf8');
    const metrics = [
      ['⚡ Energy', 'energy', bot.energy],
      ['🍲 Nourishment', 'nourish', bot.nourish],
      ['💬 Companionship', 'comp', bot.comp]
    ].map(([title, color, value]) => `
      <div class="metric-row">
        <div class="metric-meta"><span>${title}</span><span>${Number.isFinite(value) ? percentage(value) + '%' : '—'}</span></div>
        <div class="bar-wrap"><div class="bar-fill" style="width: ${percentage(value)}%; background: var(--${color});"></div></div>
      </div>`).join('');
    const resident = scalar(bot.id);
    const watchUrl = httpUrl('https://museworld.lol/?' + new URLSearchParams({ resident }));
    card.innerHTML = `
      <div class="bot-header">
        <div class="bot-identity">
          <div class="avatar-icon">${escapeHtml(bot.icon ?? '🤖')}</div>
          <div class="bot-names">
            <h3>${escapeHtml(bot.name)}</h3>
            <p>👑 ${escapeHtml(bot.crowns ?? '—')} Crowns</p>
          </div>
        </div>
        <span class="role-tag">${escapeHtml((scalar(bot.role) || 'bot').split(' ')[0])}</span>
      </div>
      <div class="metrics">${metrics}</div>
      <div class="inventory-section">
        <div style="font-size: 11px; color: var(--text-muted); font-weight: 600; margin-bottom: 4px;">INVENTORY</div>
        <div class="inv-pills">
          <span class="inv-pill">🪵 ${escapeHtml(bot.inv?.timber ?? '—')} Timber</span>
          <span class="inv-pill">🌸 ${escapeHtml(bot.inv?.pollen ?? '—')} Pollen</span>
          <span class="inv-pill">⏳ ${escapeHtml(bot.inv?.sand ?? '—')} Sand</span>
        </div>
      </div>
      ${resident ? `<a class="watch-btn" href="${watchUrl}" target="_blank" rel="noopener noreferrer">Watch ${escapeHtml(bot.name)} in 3D ↗</a>` : ''}`;
    container.appendChild(card);
  });
}

function recordList(value) {
  return Array.isArray(value) && value.every(record => record && typeof record === 'object' && !Array.isArray(record));
}

let snapshotTime = null;
async function pollSnapshot() {
  try {
    const data = await fetchJSON(statusUrl, { cache: 'no-store' });
    const hasResearch = document.getElementById('research-container');
    if (!recordList(data?.bots) || (hasResearch &&
        (!validRoundId(data.research?.round) || !recordList(data.research.submissions) || !recordList(data.research.payouts)))) {
      throw new Error('Invalid snapshot');
    }
    renderBots(data.bots);
    const total = pick => data.bots.reduce((sum, bot) => {
      const value = pick(bot);
      return sum + (Number.isFinite(value) ? value : 0);
    }, 0);
    setText('headCrowns', total(bot => bot.crowns));
    setText('headTimber', total(bot => bot.inv?.timber));
    setText('headPollen', total(bot => bot.inv?.pollen));
    setText('headSand', total(bot => bot.inv?.sand));
    setText('synClimate', data.climate ?? 'Unavailable');
    setText('synFood', data.food ?? 'Unavailable');
    if (hasResearch) {
      research = data.research;
      renderResearch();
      updateRoundClocks();
    }
    snapshotTime = sourceTime(data.updatedAt);
    setText('syncText', 'Snapshot: ' + snapshotTime);
  } catch {
    setText('syncText', snapshotTime ? 'Refresh failed · Last snapshot: ' + snapshotTime : 'Dashboard snapshot unavailable');
  }
}

function initTools() {
  const select = document.getElementById('catSelect');
  Array.from(new Set(TOOLS.map(tool => tool.category))).sort().forEach(category => {
    const option = document.createElement('option');
    option.value = category;
    option.textContent = category;
    select.appendChild(option);
  });
  renderTools(TOOLS);
}

function renderTools(tools) {
  const container = document.getElementById('tools-container');
  container.textContent = '';
  tools.forEach(tool => {
    const card = document.createElement('div');
    card.className = 'tool-card';
    card.innerHTML = `
      <div class="tool-header"><div>
        <div class="tool-cat">${escapeHtml(tool.category)}</div>
        <div class="tool-title">${escapeHtml(tool.name)}</div>
      </div></div>
      <div class="tool-desc">${escapeHtml(tool.description)}</div>
      <div class="tool-meta">
        <span>Catalog entry</span>
        <button class="btn-test" type="button">Tool Details</button>
      </div>`;
    card.querySelector('button').addEventListener('click', () => openToolDetails(tool));
    container.appendChild(card);
  });
}

function filterTools() {
  const query = document.getElementById('toolSearch').value.toLowerCase();
  const category = document.getElementById('catSelect').value;
  renderTools(TOOLS.filter(tool => (category === 'ALL' || tool.category === category) &&
    [tool.name, tool.description, tool.id].some(value => value.toLowerCase().includes(query))));
}

function openToolDetails(tool) {
  setText('modalToolTitle', tool.name);
  setText('modalToolDesc', tool.description);
  document.getElementById('testModal').classList.add('active');
}

function closeModal() {
  document.getElementById('testModal').classList.remove('active');
}

function closeModalOnBg(event) {
  if (event.target.id === 'testModal') closeModal();
}

async function copyWalletAddress() {
  const address = document.getElementById('walletAddress').textContent.trim();
  const button = document.querySelector('#tab-monitor .btn-copy');
  try {
    await navigator.clipboard.writeText(address);
    const label = button.textContent;
    button.textContent = 'Copied!';
    setTimeout(() => { button.textContent = label; }, 2000);
  } catch {
    alert('Could not copy the wallet address. You can copy it manually.');
  }
}

async function copySolanaAddress() {
  const address = document.getElementById('solanaWalletDisplay').textContent.trim();
  try {
    await navigator.clipboard.writeText(address);
    alert('Grace Solana Research Wallet copied: ' + address);
  } catch {
    alert('Could not copy the wallet address. You can copy it manually.');
  }
}

function switchTab(tabId) {
  const tab = document.getElementById('tab-' + tabId);
  if (!tab) return;
  document.querySelectorAll('.tab-btn').forEach(button => button.classList.toggle(
    'active', button.getAttribute('onclick') === "switchTab('" + tabId + "')"
  ));
  document.querySelectorAll('.tab-content').forEach(content => content.classList.toggle('active', content === tab));
  window.location.hash = tabId;
  if (tabId === 'research') {
    fetchLiveRound();
    fetchSolanaBalance();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  initTools();
  pollSnapshot();
  const tabId = window.location.hash.slice(1);
  if (tabId) switchTab(tabId);
  setInterval(pollSnapshot, 15000);
  if (document.getElementById('tab-research')) {
    updateRoundClocks();
    setInterval(updateRoundClocks, 1000);
    setInterval(fetchLiveRound, 15000);
    setInterval(fetchSolanaBalance, 20000);
  }
});
