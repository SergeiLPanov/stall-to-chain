/* Каркас интерфейса: состояние UI, рендер, делегирование событий, анимации, сохранение. */
(function () {
  const Shop = (window.Shop = window.Shop || {});
  const UI = (Shop.UI = {
    state: null,
    tab: 'world',
    storeId: 'S1',
    forms: {
      buy: { sku: 'water', qty: 20 },
      sell: { sku: 'water', qty: 1 },
      withdraw: { amount: 500 },
      rule: { storeId: 'all', sku: 'all', mode: 'adaptive', threshold: 5, qty: 20, coverDays: 3 },
      openStore: { name: '' },
    },
    opsFilter: { q: '', type: 'all', storeId: 'all', source: 'all', sku: 'all', dayFrom: '', dayTo: '' },
    opsPage: 0,
    expandedOp: null,
    report: { preset: '7', from: 1, to: 1, storeId: 'all' },
    goodsFilter: { q: '', status: 'all' },
    adapt: { sku: 'all' },
    lastSummary: null,
    prevCash: null,
  });

  const $ = (sel, root = document) => root.querySelector(sel);
  UI.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => Shop.fmtMoney(n);

  /* ---------- сохранение ---------- */
  let saveTimer = null;
  UI.persist = function () {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => Shop.Storage.save(UI.state), 250);
  };

  /* ---------- тосты и модалки ---------- */
  UI.toast = function (text, kind = '') {
    const el = document.createElement('div');
    el.className = 'toast ' + kind;
    el.innerHTML = text;
    $('#toasts').appendChild(el);
    const ttl = kind === 'err' ? 7000 : 4500;
    setTimeout(() => el.remove(), ttl);
    const all = $('#toasts').children;
    if (all.length > 4) all[0].remove();
  };

  UI.modal = function (html, onMount) {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
    back.addEventListener('click', (e) => {
      if (e.target === back || e.target.closest('[data-close]')) back.remove();
    });
    document.body.appendChild(back);
    if (onMount) onMount(back);
    return back;
  };

  UI.confirm = function (title, text, okLabel, onOk) {
    UI.modal(`<h2>${title}</h2><p>${text}</p><div class="row" style="justify-content:flex-end">
      <button class="btn" data-close>Отмена</button><button class="btn primary" data-ok>${okLabel}</button></div>`,
    (m) => m.querySelector('[data-ok]').addEventListener('click', () => { m.remove(); onOk(); }));
  };

  /* ---------- результат действия ---------- */
  /** Единая обработка результата: тост + сохранение + перерисовка. */
  UI.apply = function (res, opts = {}) {
    if (!res.ok) {
      UI.toast('⛔ ' + UI.esc(res.error), 'err');
      if (res.op) { UI.persist(); UI.render(); }
      return false;
    }
    if (res.message) UI.toast('✅ ' + UI.esc(res.message), 'ok');
    UI.persist();
    UI.render();
    if (opts.after) opts.after(res);
    return true;
  };

  /* ---------- рендер ---------- */
  UI.render = function () {
    const s = UI.state;
    if (!Shop.storeById(s, UI.storeId)) UI.storeId = s.stores[0].id;
    const stage = Shop.stageOf(s);
    $('#day').textContent = `День ${s.day}`;
    $('#stage').textContent = `${stage.icon} ${stage.name}`;
    renderKpis();
    renderTabs();
    const view = Shop.Views[UI.tab] || Shop.Views.world;
    $('#view').innerHTML = view();
  };

  function renderKpis() {
    const s = UI.state;
    const y = s.daily.filter((d) => d.day === s.day - 1);
    const yRev = y.reduce((a, d) => a + d.revenue, 0);
    const yCust = y.reduce((a, d) => a + d.customers, 0);
    const p7 = Shop.Ledger.periodReport(s, { from: Math.max(1, s.day - 7), to: s.day - 1 });
    const units = s.stores.reduce((a, st) => a + Object.values(st.stock).reduce((b, q) => b + q, 0), 0);
    const cashCls = UI.prevCash == null || UI.prevCash === s.cash ? '' : s.cash > UI.prevCash ? 'flash-up' : 'flash-down';
    UI.prevCash = s.cash;
    $('#kpis').innerHTML = `
      <div class="kpi main ${cashCls}" title="Деньги бизнеса: из них оплачиваются поставки, аренда и зарплата">
        <div class="label">💰 Деньги бизнеса</div><div class="value ${s.cash < 0 ? 'neg' : ''}">${money(s.cash)}</div>
        <div class="sub">${s.cash < 0 ? 'Долг! Заказы невозможны' : 'касса всех точек'}</div></div>
      <div class="kpi owner" title="Сумма, которую владелец забрал себе. Не участвует в работе бизнеса.">
        <div class="label">👛 Карман владельца</div><div class="value">${money(s.ownerPocket)}</div><div class="sub">отдельно от кассы</div></div>
      <div class="kpi"><div class="label">📈 Выручка вчера</div><div class="value">${money(yRev)}</div><div class="sub">${yCust} покупателей</div></div>
      <div class="kpi" title="Выручка − себестоимость − аренда, зарплата, доставка">
        <div class="label">📊 Результат 7 дн.</div><div class="value ${p7.operatingResult < 0 ? 'neg' : 'pos'}">${money(p7.operatingResult)}</div>
        <div class="sub">расходы ${money(p7.opex + p7.cogs)}</div></div>
      <div class="kpi"><div class="label">📦 На складах</div><div class="value">${Shop.fmtNum(units)} шт.</div><div class="sub">${s.stores.length} ${s.stores.length === 1 ? 'точка' : 'точки'}</div></div>
      <div class="kpi"><div class="label">🧾 Операций</div><div class="value">${Shop.fmtNum(s.ops.length)}</div><div class="sub">правил: ${s.rules.filter((r) => r.enabled).length} активно</div></div>`;
  }

  const TABS = [
    ['world', '🏪 Мир'], ['goods', '📦 Товары'], ['ops', '🧾 Операции'], ['reports', '📊 Отчёты и сверка'],
    ['automation', '🤖 Автоматизация'], ['adaptation', '🧠 Адаптация'], ['growth', '🚀 Развитие'],
  ];
  function renderTabs() {
    const chk = Shop.nextStageCheck(UI.state);
    $('#tabs').innerHTML = TABS.map(([id, label]) => {
      const badge = id === 'growth' && chk && chk.ready ? '<span class="badge">!</span>' : '';
      return `<button class="tab ${UI.tab === id ? 'active' : ''}" data-action="tab" data-tab="${id}">${label}${badge}</button>`;
    }).join('');
  }

  /* ---------- анимации сцены ---------- */
  UI.animateDay = function (summary) {
    const lane = $('.lane');
    if (!lane || !summary) return;
    const st = summary.stores[UI.storeId];
    if (st) {
      st.visuals.forEach((v, i) => {
        setTimeout(() => {
          const w = document.createElement('div');
          w.className = 'walker';
          const face = ['🧑', '👩', '👨', '🧓', '👧', '👱', '🧔', '👩‍🦰'][i % 8];
          const mark = { ok: '✅', partial: '⚠️', empty: '🙁', price: '💸' }[v.result];
          w.innerHTML = `${face}<span class="bubble">${v.wants.join('')} ${mark}</span>`;
          lane.appendChild(w);
          setTimeout(() => w.remove(), 3300);
        }, i * 230);
      });
    }
    const autos = summary.autoOps.filter((o) => o.storeId === UI.storeId && o.type === 'purchase');
    if (autos.length) setTimeout(() => UI.truck('🤖 автозаказ'), st ? st.visuals.length * 230 + 400 : 0);
  };

  UI.truck = function (tag) {
    const scene = $('.scene');
    if (!scene) return;
    const t = document.createElement('div');
    t.className = 'truck';
    t.innerHTML = `<span class="tag">${UI.esc(tag)}</span>🚚`;
    scene.appendChild(t);
    setTimeout(() => t.remove(), 2500);
  };

  UI.coins = function (amount) {
    const scene = $('.scene');
    if (!scene) return;
    const c = document.createElement('div');
    c.className = 'coins' + (amount < 0 ? ' neg' : '');
    c.textContent = (amount > 0 ? '+' : '') + money(amount);
    scene.appendChild(c);
    setTimeout(() => c.remove(), 1500);
  };

  UI.popSlots = function (skus) {
    for (const sku of skus) {
      const el = document.querySelector(`.slot[data-sku="${sku}"]`);
      if (el) el.classList.add('pop');
    }
  };

  /* ---------- проведение дней ---------- */
  UI.runDay = function () {
    const s = UI.state;
    const summary = Shop.simulateDay(s);
    UI.lastSummary = summary;
    UI.persist();
    UI.render();
    UI.animateDay(summary);
    let revenue = 0, customers = 0, lost = 0;
    for (const st of Object.values(summary.stores)) {
      revenue += st.stats.revenue; customers += st.stats.customers;
      lost += Object.values(st.stats.perSku).reduce((a, v) => a + v.lost, 0);
    }
    UI.toast(`🌙 День ${summary.day} закрыт: ${customers} покупателей, выручка ${money(revenue)}` + (lost ? `, упущено ${lost} шт. из-за нехватки товара` : ''), 'ok');
    for (const e of summary.events) UI.toast(`📰 ${e.title}: ${e.text} (до дня ${e.untilDay})`);
    for (const op of summary.autoOps) {
      const store = Shop.storeById(s, op.storeId);
      if (op.type === 'purchase') UI.toast(`🤖 Автоматизация (${UI.esc(store.name)}): ${UI.esc(Shop.describeLines(op.lines))}, ${money(op.amount)}`, 'auto');
      else UI.toast(`🤖 Автозаказ отклонён: ${UI.esc(op.note)}`, 'err');
    }
    const chk = Shop.nextStageCheck(s);
    if (chk && chk.ready && !UI._announced) { UI._announced = chk.next.id; UI.toast(`🚀 Можно перейти на этап «${chk.next.name}» — вкладка «Развитие»`); }
  };

  UI.runDays = function (n) {
    const s = UI.state;
    const t0 = performance.now();
    const agg = Shop.simulateDays(s, n);
    const ms = Math.round(performance.now() - t0);
    UI.lastSummary = agg.last;
    UI.persist();
    UI.render();
    const rec = Shop.Ledger.reconcile(s);
    const rep = Shop.Ledger.periodReport(s, { from: agg.fromDay, to: agg.toDay });
    UI.modal(`
      <h2>⏩ Прошло ${agg.days} дн. (дни ${agg.fromDay}–${agg.toDay})</h2>
      <div class="stats">
        <div class="stat"><div class="v">${Shop.fmtNum(agg.ops)}</div><div class="l">новых операций</div></div>
        <div class="stat"><div class="v">${Shop.fmtNum(agg.customers)}</div><div class="l">покупателей</div></div>
        <div class="stat"><div class="v">${money(agg.revenue)}</div><div class="l">выручка</div></div>
        <div class="stat"><div class="v ${rep.operatingResult < 0 ? 'neg' : 'pos'}">${money(rep.operatingResult)}</div><div class="l">результат периода</div></div>
        <div class="stat"><div class="v">${agg.autoOps}</div><div class="l">автозаказов</div></div>
        <div class="stat"><div class="v ${agg.lost ? 'neg' : ''}">${Shop.fmtNum(agg.lost)}</div><div class="l">шт. упущено (нет товара)</div></div>
      </div>
      ${agg.rejected ? `<p class="neg">⛔ ${agg.rejected} автозаказ(ов) отклонено — не хватало денег.</p>` : ''}
      ${agg.events.length ? `<p>📰 События: ${agg.events.map((e) => `${e.title} (дни ${e.startDay}–${e.untilDay})`).join(', ')}</p>` : ''}
      <div class="card ${rec.ok ? 'ok' : 'bad'}" style="margin-top:12px">
        ${rec.ok ? '✅ Сверка пройдена: деньги и остатки совпадают с журналом операций.' : '❌ Сверка нашла расхождения — см. «Отчёты и сверка».'}
      </div>
      <p class="muted" style="font-size:12px">Симуляция заняла ${ms} мс.</p>
      <div class="row" style="justify-content:flex-end;margin-top:8px">
        <button class="btn" data-close data-action="goto" data-tab="ops">Открыть журнал</button>
        <button class="btn primary" data-close data-action="goto-report" data-from="${agg.fromDay}" data-to="${agg.toDay}">Сверить итоги</button>
      </div>`);
  };

  /* ---------- демо и новая игра ---------- */
  UI.buildDemo = function (days = 24) {
    const s = Shop.newGame(2024);
    Shop.purchase(s, 'S1', [{ sku: 'water', qty: 30 }, { sku: 'chips', qty: 12 }, { sku: 'choco', qty: 10 }, { sku: 'gum', qty: 12 }]);
    Shop.Automation.add(s, { storeId: 'all', sku: 'all', mode: 'adaptive', coverDays: 3 });
    for (let d = 0; d < days; d++) {
      Shop.simulateDay(s);
      const chk = Shop.nextStageCheck(s);
      if (chk && chk.ready) Shop.upgrade(s);
      if (d >= 12 && s.ownerPocket === 0 && s.cash > 8000) Shop.withdraw(s, 3000);
    }
    return s;
  };

  /* ---------- события ---------- */
  function bind(path, value) {
    const [form, key] = path.split('.');
    const target = form === 'opsFilter' ? UI.opsFilter : form === 'goodsFilter' ? UI.goodsFilter : form === 'report' ? UI.report : form === 'adapt' ? UI.adapt : UI.forms[form];
    const numeric = ['qty', 'amount', 'threshold', 'coverDays'].includes(key);
    target[key] = numeric && value !== '' ? Number(value) : value;
  }

  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!el.dataset.bind) return;
    bind(el.dataset.bind, el.value);
    if (el.dataset.live === 'preview') Shop.Views.updatePreviews();
    if (el.dataset.live === 'render') { UI.opsPage = 0; debounceRender(); }
  });
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!el.dataset.bind) return;
    bind(el.dataset.bind, el.value);
    if (el.dataset.live === 'render' || el.tagName === 'SELECT') { UI.opsPage = 0; UI.render(); }
  });
  let rt;
  function debounceRender() {
    clearTimeout(rt);
    rt = setTimeout(() => {
      const active = document.activeElement;
      const bindKey = active && active.dataset.bind;
      const pos = active && active.selectionStart;
      UI.render();
      if (bindKey) {
        const el = document.querySelector(`[data-bind="${bindKey}"]`);
        if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (_) { /* number inputs */ } }
      }
    }, 200);
  }

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const fn = Shop.Actions[el.dataset.action];
    if (fn) fn(el, e);
  });

  /* ---------- старт ---------- */
  UI.start = async function () {
    const params = new URLSearchParams(location.search);
    let s = null;
    if (params.has('demo')) {
      s = UI.buildDemo(Number(params.get('demo')) || 24);
      await Shop.Storage.save(s);
      history.replaceState(null, '', location.pathname + (params.get('tab') ? '?tab=' + params.get('tab') : ''));
    } else {
      s = await Shop.Storage.load();
      if (!s || s.version !== 1) s = Shop.newGame();
    }
    UI.state = s;
    UI.prevCash = s.cash;
    if (params.get('tab')) UI.tab = params.get('tab');
    UI.render();
    UI.persist();
    $('#storage-note').textContent = `Сохранение: ${Shop.Storage.backend}`;
  };
})();
