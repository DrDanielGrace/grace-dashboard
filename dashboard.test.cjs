const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = __dirname;
const pages = ['index.html', 'dashboard/index.html', 'dashboard/jobs.html',
  'dashboard/tools.html', 'dashboard/tools/index.html'];
const flush = () => new Promise(resolve => setImmediate(resolve));
const snapshot = () => JSON.parse(fs.readFileSync(path.join(root, 'status.json'), 'utf8'));

function element(id = '') {
  const classes = new Set();
  const children = [];
  let text = '';
  let listener;
  return {
    id, children, innerHTML: '', value: 'ALL',
    set textContent(value) { text = String(value); children.length = 0; },
    get textContent() { return text; },
    style: { setProperty() {} },
    classList: {
      add: name => classes.add(name),
      remove: name => classes.delete(name),
      contains: name => classes.has(name),
      toggle: (name, active) => active ? classes.add(name) : classes.delete(name)
    },
    appendChild: child => children.push(child),
    querySelector: () => ({ addEventListener: (_, callback) => { listener = callback; } }),
    click: () => listener?.()
  };
}

function dashboard(page = 'index.html') {
  const html = fs.readFileSync(path.join(root, page), 'utf8');
  const [, script, statusUrl] = html.match(/<script src="([^"]+)" data-status-url="([^"]+)"><\/script>/);
  const relative = value => path.join(root, path.dirname(page), value);
  const ids = Array.from(html.matchAll(/ id="([^"]+)"/g), ([, id]) => id);
  assert.equal(new Set(ids).size, ids.length, page + ' has duplicate IDs');
  const elements = new Map(ids.map(id => [id, element(id)]));
  const tabContents = Array.from(elements.values()).filter(el => el.id.startsWith('tab-'));
  for (const [, id] of html.matchAll(/id="(tab-[^"]+)" class="tab-content active"/g)) {
    elements.get(id).classList.add('active');
  }
  const byId = id => elements.get(id) ?? null;
  const requests = [];
  const intervals = [];
  const data = { snapshot: JSON.parse(fs.readFileSync(relative(statusUrl), 'utf8')) };
  let ready;
  const context = vm.createContext({
    URL, URLSearchParams, AbortSignal,
    window: {
      location: { hash: '' },
      addEventListener(type, callback) { assert.equal(type, 'DOMContentLoaded'); ready = callback; }
    },
    document: {
      currentScript: { dataset: { statusUrl } },
      getElementById: byId,
      createElement: () => element(),
      querySelectorAll: selector => selector === '.tab-content' ? tabContents : []
    },
    setInterval: (fn, interval) => intervals.push({ fn, interval }),
    fetch: async (url, options) => {
      requests.push({ url, options });
      const result = url === statusUrl ? data.snapshot : url.includes('solana') ? data.balance : data.round;
      if (result instanceof Error) throw result;
      return { ok: result != null, json: async () => result };
    }
  });
  for (const [, inline] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) vm.runInContext(inline, context);
  vm.runInContext(fs.readFileSync(relative(script), 'utf8'), context);
  return { html, byId, context, data, requests, intervals, statusUrl, start: () => ready() };
}

test('all entry points load a valid shared script and fetch their snapshot immediately', async () => {
  for (const page of pages) {
    const view = dashboard(page);
    for (const [, handler] of view.html.matchAll(/ on(?:click|input|change)="(\w+)\(/g)) {
      assert.equal(typeof view.context[handler], 'function', page + ': ' + handler);
    }
    assert.match(view.html, /Verification is not available/);
    assert.doesNotMatch(view.html, /Run Verification|VERIFIED_OK|Execution Receipt/);
    view.start();
    await flush();
    assert.deepEqual(view.requests.map(request => request.url), [view.statusUrl]);
    assert.equal(view.byId('bots-container').children.length, 5);
    assert.equal(view.byId('tools-container').children.length, 60);
    view.byId('tools-container').children[0].click();
    assert.equal(view.byId('modalToolTitle').textContent, 'Dual-Scheme Receipt Verifier');
    assert.ok(view.byId('testModal').classList.contains('active'));
    if (page === 'dashboard/tools/index.html') {
      assert.equal(view.statusUrl, '../status.json');
      assert.ok(view.byId('tab-tools').classList.contains('active'));
    } else {
      assert.equal(view.byId('countAll').textContent, '39');
      assert.equal(view.byId('statConfirmedPaidMetax').textContent, '0.00039314 METAx');
      assert.equal(view.byId('payouts-container').children.length, 4);
      view.context.setResearchFilter('PAID');
      const cards = view.byId('research-container').children;
      assert.equal(cards.length, 3);
      for (const { innerHTML } of cards) assert.match(innerHTML, /Confirmed Paid \(Snapshot\)/);
    }
  }
});

test('fetch failures report unavailable or the last actual source timestamp', async () => {
  const view = dashboard();
  view.data.snapshot = null;
  view.start();
  await flush();
  assert.equal(view.byId('syncText').textContent, 'Dashboard snapshot unavailable');
  assert.equal(view.byId('research-container').children.length, 0);

  view.data.snapshot = snapshot();
  await view.context.pollSnapshot();
  const date = new Date(view.data.snapshot.updatedAt).toLocaleString();
  assert.equal(view.byId('syncText').textContent, 'Snapshot: ' + date);
  view.data.snapshot = new Error('offline');
  await view.context.pollSnapshot();
  assert.equal(view.byId('syncText').textContent, 'Refresh failed · Last snapshot: ' + date);
  assert.equal(view.byId('research-container').children.length, 39);
});

test('live requests run only in Research and never alter the snapshot epoch or payout total', async () => {
  const view = dashboard();
  view.start();
  await flush();
  for (const { fn, interval } of view.intervals) {
    if (interval > 1000 && fn.name !== 'pollSnapshot') await fn();
  }
  assert.equal(view.requests.length, 1);
  view.data.round = { round: { id: 1491867, phase: 'research', secondsRemaining: 20 } };
  view.data.balance = { result: { value: { uiAmountString: '0' } } };
  view.context.switchTab('research');
  await flush();
  assert.equal(view.requests.length, 3);
  assert.match(view.byId('roundSource').textContent, /Live clock: round #1491867/);
  view.context.setResearchFilter('CURRENT');
  assert.equal(view.byId('statCurrentRound').textContent, 'Round #1491866');
  assert.equal(view.byId('countCurrent').textContent, '24');
  assert.equal(view.byId('research-container').children.length, 24);
  assert.equal(view.byId('solanaBalance').textContent, 'Current METAx balance: 0');
  assert.equal(view.byId('statConfirmedPaidMetax').textContent, '0.00039314 METAx');

  view.data.round = new Error('offline');
  view.data.balance = {};
  await Promise.all([view.context.fetchLiveRound(), view.context.fetchSolanaBalance()]);
  assert.match(view.byId('roundSource').textContent, /Live clock unavailable/);
  assert.equal(view.byId('solanaBalance').textContent, 'Current METAx balance: unavailable');
  view.context.switchTab('tools');
  await Promise.all([view.context.fetchLiveRound(), view.context.fetchSolanaBalance()]);
  assert.equal(view.requests.length, 5);
});

test('rendering preserves zero, derives percentages and does not invent missing receipts', async () => {
  const view = dashboard();
  const [row] = view.data.snapshot.research.submissions;
  Object.assign(row, {
    score: 0, allocationPpm: 3338, calculationHash: null,
    status: 'confirmed_paid', txSignature: null
  });
  Object.assign(view.data.snapshot.research.summary, {
    total_allocated_points: 0, total_allocated_ppm: 0, expected_metax: 0, confirmed_metax: '100'
  });
  await view.context.pollSnapshot();
  assert.equal(view.byId('statPendingPoints').textContent, '0 Pts (0 ppm)');
  assert.equal(view.byId('statExpectedMetax').textContent, '~0 METAx queued');
  assert.equal(view.byId('statConfirmedPaidMetax').textContent, '0.00039314 METAx');
  const card = view.byId('research-container').children[0].innerHTML;
  assert.match(card, /0 Points.*0\.3338% Epoch Pool/);
  assert.match(card, /Calculation hash: Unavailable/);
  assert.match(card, /Payout receipt unavailable/);
  assert.doesNotMatch(card, /View on Solscan/);
});

test('snapshot text is escaped and only HTTP(S) evidence links are rendered', async () => {
  const view = dashboard();
  const [first, second] = view.data.snapshot.research.submissions;
  first.title = '<b>"Title"</b>';
  first.abstract = '<p>Text & detail</p>';
  first.evidenceUrl = 'ftp://example.com/evidence';
  second.evidenceUrl = 'https://example.com/?left=1&right=2';
  view.data.snapshot.bots[0].name = '<b>Bot</b>';
  view.data.snapshot.bots[0].id = 'id&another=1';
  await view.context.pollSnapshot();
  const [card, next] = view.byId('research-container').children;
  assert.match(card.innerHTML, /&lt;b&gt;&quot;Title&quot;&lt;\/b&gt;/);
  assert.match(card.innerHTML, /&lt;p&gt;Text &amp; detail&lt;\/p&gt;/);
  assert.doesNotMatch(card.innerHTML, /Primary Publication Evidence|ftp:/);
  assert.match(next.innerHTML, /https:\/\/example\.com\/\?left=1&amp;right=2/);
  assert.match(view.byId('bots-container').children[0].innerHTML, /&lt;b&gt;Bot&lt;\/b&gt;/);
  assert.match(view.byId('bots-container').children[0].innerHTML, /resident=id%26another%3D1/);
});
