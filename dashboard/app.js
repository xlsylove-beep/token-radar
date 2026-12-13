// Token Radar's plain dashboard. It reads window.RADAR (written beside
// dashboard/ by main.ts) and renders the ranked board, a filterable table,
// a per-protocol detail drawer with the model's own inputs and the
// protocol's farm plan. No network: every byte it shows is in data.js.
(function () {
  'use strict';

  const DATA = window.RADAR;
  if (!DATA) return;
  const app = document.getElementById('board');
  const state = { q: '', category: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null };

  const usdFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function money(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usdFormat.format(n);
  }
  function pct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function ageText(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }

  // The model in one function: the page recomputes a row from the snapshot
  // figures and checks the number board.json carries, so the page's code
  // and the board's data are visibly the same arithmetic. radar-2:
  // asymmetric growth, maturity bands, breadth (+4% per extra chain,
  // cap +24%), category (lending 1.10, dex/yield 1.08, perpetual 1.05,
  // staking 1.03, bridge 0.95, else 1.00). parts() returns every factor
  // so the detail view can multiply the row out in full; a tweak turns one
  // knob for the sensitivity view and never touches the board itself.
  function parts(row, model, tweak) {
    const t = tweak || {};
    const raw = row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d;
    const growth = Math.min(model.growth_cap, Math.max(model.growth_floor, raw));
    const upWeight = t.upWeight !== undefined ? t.upWeight : model.growth_up_weight;
    const downWeight = t.downWeight !== undefined ? t.downWeight : model.growth_down_weight;
    const growthMult = 1 + (growth / 100) * (growth >= 0 ? upWeight : downWeight);
    const age = row.age_days;
    const maturity = t.flatMaturity !== undefined
      ? t.flatMaturity
      : age === null || age === undefined
        ? 0.82
        : age < 90 ? 0.55
        : age < 180 ? 0.7
        : age < 365 ? 0.82
        : age < 730 ? 0.92
        : 1.0;
    const extra = Math.min(Math.max((row.chains ? row.chains.length : 1) - 1, 0), model.breadth_max_extra);
    const breadth = t.noBreadth ? 1 : 1 + extra * model.breadth_per_chain;
    const c = (row.category || '').toLowerCase();
    const category = t.neutralCategory
      ? 1
      : c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0
        ? 1.1
        : c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0
          ? 1.08
          : c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0
            ? 1.05
            : c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0
              ? 1.03
              : c.indexOf('bridge') >= 0
                ? 0.95
                : 1.0;
    const base = t.baseMultiple !== undefined ? t.baseMultiple : model.base_multiple;
    const implied = Math.max(1, Math.round(row.tvl_usd * base * growthMult * maturity * breadth * category));
    return { growth: growth, growthMult: growthMult, maturity: maturity, breadth: breadth, category: category, base: base, implied: implied };
  }
  function impliedValue(row, model) {
    return parts(row, model).implied;
  }

  // Sensitivity: the same board re-ranked with one knob turned at a time.
  // The board itself never changes; this only shows how much of the ranking
  // is the snapshot and how much is the model's taste. Ranks are recomputed
  // inside the board's 200 rows with the board's own tiebreak (slug order).
  const SCENARIOS = [
    { name: 'Base multiple 0.20 or 0.30', tweak: { baseMultiple: 0.2 }, note: 'a pure scale: every value moves together' },
    { name: 'Growth weight symmetric 0.50 / 0.50', tweak: { upWeight: 0.5, downWeight: 0.5 }, note: 'downside no longer punished harder' },
    { name: 'Breadth switched off', tweak: { noBreadth: true }, note: 'multi-chain distribution earns nothing' },
    { name: 'Category neutral, all 1.00', tweak: { neutralCategory: true }, note: 'fee model earns nothing' },
    { name: 'Maturity flat at 0.82', tweak: { flatMaturity: 0.82 }, note: 'age earns nothing' }
  ];
  function scenarioRanks(tweak) {
    const scored = DATA.rows.map(function (r) {
      return { slug: r.slug, implied: parts(r, DATA.model, tweak).implied };
    });
    scored.sort(function (a, b) {
      if (b.implied !== a.implied) return b.implied - a.implied;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
    const ranks = {};
    scored.forEach(function (s, i) { ranks[s.slug] = i + 1; });
    return ranks;
  }
  // Each scenario's summary against the board's ranks, plus every row's
  // rank range across scenarios for the detail view. Computed once.
  const sensitivity = (function () {
    const range = {};
    DATA.rows.forEach(function (r) { range[r.slug] = [r.rank, r.rank]; });
    const summary = SCENARIOS.map(function (sc) {
      const ranks = scenarioRanks(sc.tweak);
      const moves = DATA.rows.map(function (r) { return Math.abs(ranks[r.slug] - r.rank); });
      const sortedMoves = moves.slice().sort(function (a, b) { return a - b; });
      const median = sortedMoves[Math.floor(sortedMoves.length / 2)];
      const topKept = DATA.rows.filter(function (r) { return r.rank <= 10 && ranks[r.slug] <= 10; }).length;
      let biggest = DATA.rows[0];
      DATA.rows.forEach(function (r) {
        if (Math.abs(ranks[r.slug] - r.rank) > Math.abs(ranks[biggest.slug] - biggest.rank)) biggest = r;
        if (ranks[r.slug] < range[r.slug][0]) range[r.slug][0] = ranks[r.slug];
        if (ranks[r.slug] > range[r.slug][1]) range[r.slug][1] = ranks[r.slug];
      });
      return {
        name: sc.name,
        note: sc.note,
        topKept: topKept,
        median: median,
        biggestName: biggest.name,
        biggestFrom: biggest.rank,
        biggestTo: ranks[biggest.slug]
      };
    });
    return { summary: summary, range: range };
  })();

  function h(tag, attrs) {
    const node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (let i = 2; i < arguments.length; i++) {
      const child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // The farm plan is the same derivation main.ts writes to board.json:
  // category, chains, TVL and age decide the action, the capital, the hold
  // and every cost and time. No name is special-cased.
  function mainChain(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function stakeFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionText(p, capital, chain) {
    const c = (p.category || '').toLowerCase();
    const name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + capital + " of the protocol's yield asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function stepLine(step) {
    let s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function gasText(chain) {
    const c = (chain || '').toLowerCase();
    if (c.indexOf('ethereum') >= 0) return 'about $8 of gas';
    if (c.indexOf('solana') >= 0) return 'about $0.05 of gas';
    if (c.indexOf('base') >= 0 || c.indexOf('arbitrum') >= 0 || c.indexOf('optimism') >= 0 || c.indexOf('polygon') >= 0 || c.indexOf('bnb') >= 0) return 'about $0.50 of gas';
    return 'about $2 of gas';
  }
  function planSteps(p) {
    const chain = mainChain(p);
    const capital = stakeFor(p);
    const hold = holdFor(p.age_days);
    const gas = gasText(chain);
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: "Before any money moves, open the protocol's own site from its DefiLlama listing and check its points or rewards page and its audit link.", cost: 'no fee to check', time: '10 minutes' },
      { text: 'Send a $10 test transaction on ' + chain + ' first and confirm it lands before you send the full amount.', cost: '$10 of test capital and ' + gas, time: '10 minutes' },
      { text: actionText(p, capital, chain), cost: '$' + capital + ' of capital and ' + gas, time: '15 minutes to set up' },
      { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote, and log the date.', cost: gas + ' a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes. Never pay to claim.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' }
    ].map(stepLine);
  }

  function readState() {
    const hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    const params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
  }
  function writeState() {
    const params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.selected) params.set('p', state.selected);
    const next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function visibleRows() {
    const q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (!q) return true;
      const hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function orderedRows(list) {
    const key = state.sort;
    return list.slice().sort(function (a, b) {
      let av;
      let bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function topBar() {
    return h('header', { class: 'top' },
      h('div', { class: 'brand' }, h('span', { class: 'mark' }), h('span', { class: 'brand-name', text: 'Token Radar' })),
      h('div', { class: 'top-meta' },
        h('span', { text: 'Snapshot ' + DATA.as_of }),
        h('span', { text: 'DefiLlama protocol index' }),
        h('span', { text: DATA.model_version + ' model' })
      )
    );
  }

  function intro() {
    return h('section', { class: 'lede' },
      h('div', null,
        h('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        h('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds ' + DATA.early_size + ' pre-token protocols below that floor. Implied value is a model, not a promise.' })
      ),
      h('div', { class: 'facts' },
        h('div', { class: 'fact' }, h('span', { text: 'Watchlist covered' }), h('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        h('div', { class: 'fact' }, h('span', { text: 'Pre-token rows scored' }), h('b', { text: String(DATA.board_size) })),
        h('div', { class: 'fact' }, h('span', { text: 'Early rows below the floor' }), h('b', { text: String(DATA.early_size) })),
        h('div', { class: 'fact' }, h('span', { text: 'Live-token protocols set aside' }), h('b', { text: String(DATA.live_size) }))
      )
    );
  }

  function filterBar() {
    const categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    const search = h('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeState(); draw(); });
    const select = h('select', { id: 'category', 'aria-label': 'Filter by category' },
      h('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return h('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    select.addEventListener('change', function () { state.category = select.value; writeState(); draw(); });
    const pre = h('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; draw(); } });
    const live = h('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; draw(); } });
    return h('div', { class: 'controls' },
      h('div', { class: 'field' }, h('label', { for: 'q', text: 'Search' }), search),
      h('div', { class: 'field' }, h('label', { for: 'category', text: 'Category' }), select),
      h('div', { class: 'field' }, h('span', { class: 'sub', text: 'Token status' }), h('div', { class: 'tabs' }, pre, live)),
      h('span', { class: 'count', text: state.tab === 'pre-token' ? visibleRows().length + ' rows shown' : DATA.live.length + ' live-token protocols' })
    );
  }

  function sortCell(key, label) {
    return h('th', { scope: 'col' },
      h('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } draw(); } },
        label,
        state.sort === key ? h('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardView() {
    const list = orderedRows(visibleRows());
    if (list.length === 0) {
      return h('div', { class: 'panel' }, h('div', { class: 'empty' },
        h('h2', { text: 'No protocol matches that filter' }),
        h('p', { text: 'Clear the search or pick another category to see the board again.' }),
        h('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; writeState(); draw(); } })
      ));
    }
    const max = list[0].implied_value_usd || 1;
    const tbody = h('tbody');
    list.forEach(function (r) {
      const growth = r.change_7d === null ? 'n/a' : pct(r.change_7d);
      const growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      const tr = h('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { showDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); showDetail(r.slug); } }
      },
        h('td', { class: 'num', text: String(r.rank) }),
        h('td', null, h('div', { class: 'name' },
          h('b', { text: r.name }),
          h('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        h('td', { class: 'num', text: money(r.tvl_usd) }),
        h('td', { class: 'num ' + growthClass, text: growth }),
        h('td', { class: 'num', text: ageText(r.age_days) }),
        h('td', null, h('div', { class: 'implied' },
          h('div', { class: 'bar', 'aria-hidden': 'true' }, h('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          h('span', { class: 'num', text: money(r.implied_value_usd) })
        )),
        h('td', null, h('span', { class: 'status', text: 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return h('div', { class: 'panel' },
      h('div', { class: 'table-wrap' },
        h('table', null,
          h('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' }),
          h('thead', null, h('tr', null,
            sortCell('implied', 'Rank'),
            sortCell('name', 'Protocol'),
            sortCell('tvl', 'TVL'),
            sortCell('growth', '7d'),
            sortCell('age', 'Age'),
            sortCell('implied', 'Implied value'),
            h('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveView() {
    const tbody = h('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(h('tr', null,
        h('td', { class: 'num', text: 'live' }),
        h('td', null, h('div', { class: 'name' }, h('b', { text: r.name }), h('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        h('td', { class: 'num', text: money(r.tvl_usd) }),
        h('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: pct(r.change_7d) }),
        h('td', { class: 'num', text: money(r.mcap_usd) }),
        h('td', null, h('span', { class: 'status', text: 'already trades' }))
      ));
    });
    return h('div', { class: 'panel' },
      h('div', { class: 'table-wrap' },
        h('table', null,
          h('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          h('thead', null, h('tr', null, h('th', { scope: 'col', text: 'Status' }), h('th', { scope: 'col', text: 'Protocol' }), h('th', { scope: 'col', text: 'TVL' }), h('th', { scope: 'col', text: '7d' }), h('th', { scope: 'col', text: 'Market cap' }), h('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function modelBox() {
    const m = DATA.model;
    return h('section', { class: 'panel model' },
      h('h2', { text: 'How implied value is computed' }),
      h('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
      h('div', { class: 'formula' },
        'implied = round( tvl_usd x ' + m.base_multiple + ' x growth x maturity x breadth x category ) — growth: upside x ' + m.growth_up_weight + ', downside x ' + m.growth_down_weight + '; maturity: <90d 0.55, <180d 0.70, <365d 0.82, <730d 0.92, else 1.00; breadth: +4% per extra chain, cap +24%; category: lending 1.10, dex/yield 1.08, perpetual 1.05, staking 1.03, bridge 0.95, else 1.00'
      ),
      h('p', { class: 'sub', text: 'TVL and seven-day growth come from the snapshot. Age is the time since the protocol was first listed; an unlisted age uses 0.82. Breadth counts chains, category groups by fee model. No protocol name is special-cased. The early radar is every pre-token protocol below the watchlist floor, by TVL, and the live-token protocols are set aside with their market caps shown. Open any row to see its six factors multiplied out in full.' })
    );
  }

  function sensitivityBox() {
    const tbody = h('tbody');
    sensitivity.summary.forEach(function (s) {
      tbody.appendChild(h('tr', null,
        h('td', null, h('div', { class: 'name' }, h('b', { text: s.name }), h('span', { class: 'sub', text: s.note }))),
        h('td', { class: 'num', text: s.topKept + ' / 10' }),
        h('td', { class: 'num', text: String(s.median) }),
        h('td', { class: 'num', text: s.biggestFrom === s.biggestTo ? 'none' : s.biggestName + ' #' + s.biggestFrom + ' to #' + s.biggestTo })
      ));
    });
    return h('section', { class: 'panel model' },
      h('h2', { text: 'Sensitivity: how much of the ranking is the model?' }),
      h('p', { class: 'sub', text: 'The same snapshot and the same 200 rows, re-ranked with one knob turned at a time. The board above never changes; this shows which ranks are the snapshot speaking and which are the model\u2019s taste. A rank that survives every scenario is a sturdier signal than one that needs every multiplier to go its way.' }),
      h('div', { class: 'table-wrap' },
        h('table', null,
          h('caption', { class: 'sub', text: 'Each scenario against the board: how many of the top 10 stay in the top 10, the median rank move across all 200 rows, and the single biggest mover.' }),
          h('thead', null, h('tr', null,
            h('th', { scope: 'col', text: 'Scenario' }),
            h('th', { scope: 'col', text: 'Top 10 kept' }),
            h('th', { scope: 'col', text: 'Median move' }),
            h('th', { scope: 'col', text: 'Biggest mover' })
          )),
          tbody
        )
      ),
      h('p', { class: 'sub', text: 'Open any row: its detail view gives the rank range it holds across these scenarios.' })
    );
  }

  const dialog = h('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeState(); });

  function showDetail(slug) {
    const row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeState();
    dialog.textContent = '';
    const steps = planSteps(row);
    dialog.appendChild(h('div', { class: 'detail-head' },
      h('div', null,
        h('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size }),
        h('h2', { id: 'detail-title', text: row.name }),
        h('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      h('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    const p = parts(row, DATA.model);
    const chainCount = row.chains ? row.chains.length : 0;
    const notes = [];
    if (row.change_7d === null || row.change_7d === undefined) {
      notes.push('Seven-day growth is missing in the snapshot, so it is scored as 0%: the growth multiplier carries no signal for this row.');
    } else if (row.change_7d > DATA.model.growth_cap || row.change_7d < DATA.model.growth_floor) {
      notes.push('Growth of ' + pct(row.change_7d) + ' is clamped to ' + pct(p.growth) + ' for scoring, so one week cannot dominate the rank.');
    }
    if (row.age_days === null || row.age_days === undefined) {
      notes.push('Listing age is unknown, so maturity counts as the 0.82 band rather than a measured age.');
    }
    if (chainCount === 0) {
      notes.push('No chain is named in the snapshot, so breadth counts as a single chain.');
    }
    const range = sensitivity.range[row.slug];
    dialog.appendChild(h('section', { class: 'detail-section' },
      h('h3', { text: 'Implied value, multiplied out' }),
      h('div', { class: 'equation' },
        h('div', null, h('span', { text: 'TVL' }), h('b', { class: 'num', text: money(row.tvl_usd) })),
        h('div', null, h('span', { text: 'x Base multiple' }), h('b', { class: 'num', text: String(p.base) })),
        h('div', null, h('span', { text: 'x Growth multiplier (' + pct(row.change_7d) + ' in 7d)' }), h('b', { class: 'num', text: p.growthMult.toFixed(4) })),
        h('div', null, h('span', { text: 'x Maturity multiplier (age ' + ageText(row.age_days) + ')' }), h('b', { class: 'num', text: p.maturity.toFixed(2) })),
        h('div', null, h('span', { text: 'x Breadth multiplier (' + chainCount + (chainCount === 1 ? ' chain' : ' chains') + ')' }), h('b', { class: 'num', text: p.breadth.toFixed(2) })),
        h('div', null, h('span', { text: 'x Category multiplier (' + (row.category || 'Other') + ')' }), h('b', { class: 'num', text: p.category.toFixed(2) })),
        h('div', { class: 'product' }, h('span', { text: '= Implied value' }), h('b', { class: 'num', text: money(row.implied_value_usd) }))
      ),
      h('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the same function scores every protocol. The page recomputes this row as ' + money(p.implied) + (p.implied === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' }),
      notes.length > 0
        ? h('ul', { class: 'notes' }, notes.map(function (n) { return h('li', { text: n }); }))
        : null,
      h('p', { class: 'sub', text: range[0] === range[1]
        ? 'Sensitivity: rank #' + row.rank + ' holds in every scenario below.'
        : 'Sensitivity: across the scenarios below this protocol ranks between #' + range[0] + ' and #' + range[1] + ' (board rank #' + row.rank + ').' })
    ));
    dialog.appendChild(h('section', { class: 'detail-section' },
      h('h3', { text: 'Farm plan' }),
      h('ol', { class: 'steps' }, steps.map(function (s) {
        const at = s.indexOf(' Cost: ');
        const action = at >= 0 ? s.slice(0, at) : s;
        const tail = at >= 0 ? s.slice(at + 1) : '';
        return h('li', null, h('b', { text: action }), h('span', { class: 'cost', text: tail }));
      }))
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function draw() {
    app.textContent = '';
    const shell = h('div', { class: 'shell' });
    shell.appendChild(topBar());
    shell.appendChild(intro());
    shell.appendChild(filterBar());
    shell.appendChild(state.tab === 'pre-token' ? boardView() : liveView());
    if (state.tab === 'pre-token') {
      shell.appendChild(modelBox());
      shell.appendChild(sensitivityBox());
    }
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) showDetail(state.selected);
  }

  readState();
  draw();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
