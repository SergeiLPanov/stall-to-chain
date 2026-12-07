/* Игровое ядро. Единственный способ изменить деньги или остатки — записать операцию
 * через addOp(): так каждая копейка и каждая единица товара имеют след в журнале,
 * а сверка (ledger.js) может пересчитать всё с нуля и сравнить с текущим состоянием.
 *
 * Типы операций:
 *   capital    — стартовый капитал (+)
 *   purchase   — поставка: +запас, −деньги (товар + доставка)
 *   sale       — продажа: −запас, +деньги
 *   expense    — аренда / зарплата (−)
 *   investment — переход на этап / открытие точки (−)
 *   withdrawal — владелец забрал деньги себе (− из кассы бизнеса, + в карман владельца)
 *   rejected   — автозаказ не выполнен: не хватило денег (0)
 *   price      — изменение цены (0), чтобы было видно, почему изменились продажи
 */
(function () {
  const Shop = (window.Shop = window.Shop || {});
  const { PRODUCT, PRODUCTS, STAGES } = Shop;

  const clone = (o) => JSON.parse(JSON.stringify(o));

  Shop.newGame = function (seed) {
    seed = seed == null ? (Date.now() % 1e9) | 0 : seed;
    const state = {
      version: 1,
      seed,
      rng: { s: seed },
      day: 1,
      stage: 0,
      cash: 0,
      ownerPocket: 0,
      stores: [],
      ops: [],
      nextOpId: 1,
      rules: [],
      nextRuleId: 1,
      adaptation: { params: clone(Shop.ADAPT_DEFAULTS), forecasts: {}, log: [], resetCount: 0 },
      events: [],
      eventLog: [],
      daily: [],
    };
    addStore(state, 'Ларёк у метро');
    addOp(state, { type: 'capital', storeId: null, amount: Shop.START_CASH, note: 'Стартовый капитал' });
    return state;
  };

  /* ---------- вспомогательные ---------- */

  Shop.stageOf = (state) => STAGES[state.stage];
  Shop.unlockedProducts = (state) => PRODUCTS.filter((p) => p.stage <= state.stage);
  Shop.storeById = (state, id) => state.stores.find((s) => s.id === id);

  function addStore(state, name) {
    const id = 'S' + (state.stores.length + 1);
    const store = { id, name, openedDay: state.day, stock: {}, avgCost: {}, prices: {} };
    state.stores.push(store);
    initProducts(state, store);
    return store;
  }

  function initProducts(state, store) {
    for (const p of Shop.unlockedProducts(state)) {
      if (store.stock[p.sku] == null) store.stock[p.sku] = 0;
      if (store.avgCost[p.sku] == null) store.avgCost[p.sku] = p.cost;
      if (store.prices[p.sku] == null) store.prices[p.sku] = p.refPrice;
      Shop.Adaptation.ensure(state, store.id, p.sku);
    }
  }

  /** Записывает операцию и применяет её денежный эффект. Остатки меняют вызывающие функции
   * и фиксируют stockBefore/stockAfter в строках операции. */
  function addOp(state, op) {
    const full = Object.assign(
      { id: state.nextOpId++, day: state.day, source: 'player', lines: [], amount: 0, note: '' },
      op
    );
    full.cashBefore = state.cash;
    state.cash += full.amount;
    full.cashAfter = state.cash;
    state.ops.push(full);
    return full;
  }
  Shop._addOp = addOp;

  const ok = (op, message) => ({ ok: true, op, message });
  const fail = (error) => ({ ok: false, error });

  function isInt(n) { return Number.isInteger(n); }

  /* ---------- действия игрока и системы ---------- */

  /**
   * Поставка. items: [{sku, qty}].
   * Если денег не хватает: заказ игрока отклоняется целиком (без операции, с объяснением);
   * автозаказ уменьшается до доступной суммы, а если не хватает даже на 1 шт. — пишется операция rejected.
   */
  Shop.purchase = function (state, storeId, items, opts = {}) {
    const store = Shop.storeById(state, storeId);
    if (!store) return fail('Магазин не найден');
    const stage = Shop.stageOf(state);
    const auto = opts.source === 'auto';
    const lines = [];
    for (const it of items) {
      const p = PRODUCT[it.sku];
      if (!p || p.stage > state.stage) return fail(`Товар «${it.sku}» ещё недоступен на этом этапе`);
      let qty = Number(it.qty);
      if (!isInt(qty) || qty <= 0) return fail('Количество должно быть целым числом больше нуля');
      const free = stage.capacity - store.stock[p.sku];
      if (qty > free) {
        if (!auto) return fail(`На складе места только на ${free} шт. «${p.name}» (вместимость ${stage.capacity})`);
        qty = free;
      }
      if (qty > 0) lines.push({ sku: p.sku, qty, unitPrice: p.cost });
    }
    if (!lines.length) return fail('Склад заполнен — заказывать нечего');

    const fee = stage.deliveryFee;
    let goods = lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);

    if (goods + fee > state.cash) {
      if (!auto) {
        return fail(
          `Не хватает денег: поставка стоит ${Shop.fmtMoney(goods + fee)} (товар ${Shop.fmtMoney(goods)} + доставка ${Shop.fmtMoney(fee)}), ` +
          `в кассе ${Shop.fmtMoney(state.cash)}. Заказ не оформлен, остатки и деньги не изменились.`
        );
      }
      // автозаказ: урезаем количество, пока не влезем в бюджет
      let budget = state.cash - fee;
      for (const l of lines) {
        const affordable = Math.max(0, Math.floor(budget / l.unitPrice));
        l.qty = Math.min(l.qty, affordable);
        budget -= l.qty * l.unitPrice;
      }
      const left = lines.filter((l) => l.qty > 0);
      if (!left.length) {
        const op = addOp(state, {
          type: 'rejected', storeId, source: 'auto', ruleId: opts.ruleId, amount: 0,
          lines: items.map((it) => ({ sku: it.sku, qty: 0, wanted: it.qty, unitPrice: PRODUCT[it.sku].cost, stockBefore: store.stock[it.sku], stockAfter: store.stock[it.sku] })),
          note: `${opts.note || 'Автозаказ'} — отклонён: в кассе ${Shop.fmtMoney(state.cash)}, нужно минимум ${Shop.fmtMoney(fee + Math.min(...items.map((i) => PRODUCT[i.sku].cost)))}`,
        });
        return { ok: false, op, error: op.note };
      }
      opts = Object.assign({}, opts, { note: (opts.note || '') + ' (урезан: не хватало денег)' });
      lines.splice(0, lines.length, ...left);
      goods = lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
    }

    for (const l of lines) {
      const before = store.stock[l.sku];
      const after = before + l.qty;
      store.avgCost[l.sku] = (before * store.avgCost[l.sku] + l.qty * l.unitPrice) / after;
      store.stock[l.sku] = after;
      l.stockBefore = before;
      l.stockAfter = after;
    }
    const op = addOp(state, {
      type: 'purchase', storeId, source: opts.source || 'player', ruleId: opts.ruleId,
      lines, goods, fee, amount: -(goods + fee), note: opts.note || 'Поставка от поставщика',
    });
    return ok(op, `Поставка принята: ${describeLines(lines)}. Списано ${Shop.fmtMoney(goods + fee)}.`);
  };

  /** Продажа по текущим ценам магазина. Продать больше остатка нельзя. */
  Shop.sell = function (state, storeId, items, opts = {}) {
    const store = Shop.storeById(state, storeId);
    if (!store) return fail('Магазин не найден');
    const lines = [];
    for (const it of items) {
      const p = PRODUCT[it.sku];
      if (!p || p.stage > state.stage) return fail('Товар недоступен');
      const qty = Number(it.qty);
      if (!isInt(qty) || qty <= 0) return fail('Количество должно быть целым числом больше нуля');
      if (qty > store.stock[p.sku]) {
        return fail(`Нельзя продать ${qty} шт. «${p.name}»: на складе только ${store.stock[p.sku]} шт.`);
      }
      lines.push({ sku: p.sku, qty, unitPrice: store.prices[p.sku] });
    }
    if (!lines.length) return fail('Пустая продажа');
    for (const l of lines) {
      const before = store.stock[l.sku];
      store.stock[l.sku] = before - l.qty;
      l.unitCost = Math.round(store.avgCost[l.sku]);
      l.stockBefore = before;
      l.stockAfter = before - l.qty;
    }
    const amount = lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
    const op = addOp(state, {
      type: 'sale', storeId, source: opts.source || 'player', lines, amount,
      note: opts.note || 'Продажа',
    });
    return ok(op, `Продано: ${describeLines(lines)}. Получено ${Shop.fmtMoney(amount)}.`);
  };

  /** Владелец забирает деньги себе: касса бизнеса уменьшается, карман владельца растёт. */
  Shop.withdraw = function (state, amount) {
    amount = Number(amount);
    if (!isInt(amount) || amount <= 0) return fail('Сумма должна быть целым числом больше нуля');
    if (amount > state.cash) return fail(`В кассе только ${Shop.fmtMoney(state.cash)}`);
    state.ownerPocket += amount;
    const op = addOp(state, { type: 'withdrawal', storeId: null, amount: -amount, note: 'Владелец забрал деньги себе' });
    return ok(op, `Вы забрали ${Shop.fmtMoney(amount)}. В кармане: ${Shop.fmtMoney(state.ownerPocket)}.`);
  };

  Shop.setPrice = function (state, storeIds, sku, price) {
    price = Number(price);
    if (!isInt(price) || price <= 0) return fail('Цена должна быть целым числом больше нуля');
    const p = PRODUCT[sku];
    let last;
    for (const storeId of storeIds) {
      const store = Shop.storeById(state, storeId);
      const old = store.prices[sku];
      if (old === price) continue;
      store.prices[sku] = price;
      last = addOp(state, {
        type: 'price', storeId, amount: 0,
        lines: [{ sku, qty: 0, unitPrice: price, oldPrice: old, stockBefore: store.stock[sku], stockAfter: store.stock[sku] }],
        note: `Цена «${p.name}»: ${old} → ${price} ₽`,
      });
    }
    if (!last) return fail('Цена не изменилась');
    const hint = price > p.refPrice
      ? ` Это выше рыночной (${p.refPrice} ₽) — часть покупателей откажется.`
      : '';
    return ok(last, `Цена «${p.name}» теперь ${price} ₽.${hint}`);
  };

  /* ---------- развитие ---------- */

  /** Проверка условий перехода на следующий этап. Возвращает список условий с прогрессом. */
  Shop.nextStageCheck = function (state) {
    const next = STAGES[state.stage + 1];
    if (!next) return null;
    const totals = Shop.Ledger.totals(state.ops);
    const conds = [];
    const r = next.requires;
    if (r.totalRevenue) conds.push({ label: 'Выручка за всё время', have: totals.revenue, need: r.totalRevenue, money: true });
    if (r.profit7) {
      const p7 = Shop.Ledger.periodReport(state, { from: state.day - 7, to: state.day - 1 }).operatingResult;
      conds.push({ label: 'Результат за последние 7 дней > 0', have: p7, need: r.profit7, money: true });
    }
    conds.push({ label: `Деньги на ${next.id === 2 ? 'вторую точку' : 'переезд'}`, have: state.cash, need: next.cost, money: true });
    conds.forEach((c) => (c.met = c.have >= c.need));
    return { next, conds, ready: conds.every((c) => c.met) };
  };

  Shop.upgrade = function (state) {
    const chk = Shop.nextStageCheck(state);
    if (!chk) return fail('Вы уже на последнем этапе');
    if (!chk.ready) return fail('Условия перехода ещё не выполнены');
    const next = chk.next;
    const op = addOp(state, {
      type: 'investment', storeId: state.stores[0].id, amount: -next.cost,
      note: next.id === 1 ? 'Переезд из ларька в магазин' : 'Открытие второй точки — создание сети',
    });
    state.stage = next.id;
    if (next.id === 1) state.stores[0].name = 'Магазин у метро';
    for (const s of state.stores) initProducts(state, s);
    if (next.id === 2) {
      const s = addStore(state, 'Магазин №2');
      op.lines = []; op.storeId = s.id;
    }
    return ok(op, `Новый этап: ${next.icon} ${next.name}! Открыто: ${next.perks.join(', ')}.`);
  };

  Shop.openStore = function (state, name) {
    const stage = Shop.stageOf(state);
    if (state.stage < 2) return fail('Новые точки открываются на этапе «Торговая сеть»');
    if (state.stores.length >= stage.maxStores) return fail(`Максимум ${stage.maxStores} точки`);
    if (state.cash < stage.newStoreCost) return fail(`Нужно ${Shop.fmtMoney(stage.newStoreCost)}, в кассе ${Shop.fmtMoney(state.cash)}`);
    const s = addStore(state, name || 'Магазин №' + (state.stores.length + 1));
    const op = addOp(state, { type: 'investment', storeId: s.id, amount: -stage.newStoreCost, note: `Открытие точки «${s.name}»` });
    return ok(op, `Открыта новая точка «${s.name}». Её склад пуст — закупите товар или настройте правило для всей сети.`);
  };

  /* ---------- симуляция дня ---------- */

  function eventMult(state, sku) {
    let m = 1;
    for (const e of state.events) if (e.mult[sku]) m *= e.mult[sku];
    return m;
  }
  Shop.eventMult = eventMult;

  function updateEvents(state, rng, summary) {
    state.events = state.events.filter((e) => e.untilDay >= state.day);
    if (state.events.length) return;
    if (rng.next() >= Shop.EVENT_CHANCE) return;
    const unlocked = new Set(Shop.unlockedProducts(state).map((p) => p.sku));
    const pool = Shop.EVENTS.filter((e) => Object.keys(e.mult).some((k) => unlocked.has(k)));
    const ev = pool[Math.floor(rng.next() * pool.length)];
    const active = Object.assign({}, ev, { startDay: state.day, untilDay: state.day + ev.days - 1 });
    state.events.push(active);
    state.eventLog.push({ day: state.day, id: ev.id, title: ev.title, text: ev.text, until: active.untilDay });
    summary.events.push(active);
  }

  function simulateCustomers(state, store, rng, dayStats) {
    const stage = Shop.stageOf(state);
    const products = Shop.unlockedProducts(state);
    const n = Math.round(stage.traffic * (0.85 + 0.3 * rng.next()));
    const D = Shop.DEMAND;
    const visuals = [];
    dayStats.customers = n;

    for (let c = 0; c < n; c++) {
      let k = 1;
      if (rng.next() < D.extraItemChance[0]) k++;
      if (k === 2 && rng.next() < D.extraItemChance[1]) k++;
      const want = {}; // sku -> qty, которые покупатель готов купить по текущей цене
      const vis = { wants: [], result: 'ok' };
      let priceRefused = 0;
      for (let i = 0; i < k; i++) {
        const p = rng.pickWeighted(products, (pp) => pp.pop * eventMult(state, pp.sku));
        const qty = rng.next() < D.doubleQtyChance ? 2 : 1;
        vis.wants.push(p.emoji);
        const price = store.prices[p.sku];
        const accept = Math.min(1, Math.pow(p.refPrice / price, D.priceElasticity));
        if (rng.next() > accept) { priceRefused++; dayStats.perSku[p.sku].priceRefused += qty; continue; }
        want[p.sku] = (want[p.sku] || 0) + qty;
      }
      const items = [];
      let lost = 0;
      for (const [sku, qty] of Object.entries(want)) {
        const st = dayStats.perSku[sku];
        st.demand += qty;
        const can = Math.min(qty, store.stock[sku]);
        if (can > 0) items.push({ sku, qty: can });
        if (can < qty) { st.lost += qty - can; lost += qty - can; }
      }
      if (items.length) {
        const res = Shop.sell(state, store.id, items, { source: 'customer', note: `Покупатель #${c + 1}` });
        for (const l of res.op.lines) dayStats.perSku[l.sku].sold += l.qty;
        dayStats.revenue += res.op.amount;
        dayStats.receipts++;
        vis.result = lost ? 'partial' : 'ok';
        vis.amount = res.op.amount;
      } else {
        vis.result = lost ? 'empty' : priceRefused ? 'price' : 'empty';
        dayStats.leftEmpty++;
      }
      if (visuals.length < 14) visuals.push(vis);
    }
    return visuals;
  }

  function chargeExpenses(state, store) {
    const stage = Shop.stageOf(state);
    const ops = [];
    if (stage.rent) ops.push(addOp(state, { type: 'expense', category: 'rent', storeId: store.id, source: 'system', amount: -stage.rent, note: 'Аренда за день' }));
    if (stage.salary) ops.push(addOp(state, { type: 'expense', category: 'salary', storeId: store.id, source: 'system', amount: -stage.salary, note: 'Зарплата продавца' }));
    return ops;
  }

  /** Проводит текущий день: события → покупатели → расходы → адаптация → автоматизация. */
  Shop.simulateDay = function (state) {
    const rng = Shop.makeRng(state.rng);
    const summary = { day: state.day, stores: {}, events: [], autoOps: [], adaptChanges: [], firstOpId: state.nextOpId };
    updateEvents(state, rng, summary);

    for (const store of state.stores) {
      const perSku = {};
      for (const p of Shop.unlockedProducts(state)) perSku[p.sku] = { demand: 0, sold: 0, lost: 0, priceRefused: 0 };
      const dayStats = { day: state.day, storeId: store.id, customers: 0, receipts: 0, leftEmpty: 0, revenue: 0, perSku };
      const visuals = simulateCustomers(state, store, rng, dayStats);
      const exp = chargeExpenses(state, store);
      dayStats.expenses = -exp.reduce((s, o) => s + o.amount, 0);
      state.daily.push(dayStats);
      summary.stores[store.id] = { stats: dayStats, visuals };
      summary.adaptChanges.push(...Shop.Adaptation.learn(state, store.id, state.day, perSku));
    }

    // Автоматизация срабатывает вечером: поставка приходит к утру следующего дня
    summary.autoOps = Shop.Automation.run(state);
    summary.lastOpId = state.nextOpId - 1;
    summary.cashAfter = state.cash;
    state.day += 1;
    return summary;
  };

  /** Генерация большого потока операций: N дней подряд без анимации. */
  Shop.simulateDays = function (state, n) {
    const agg = { days: 0, fromDay: state.day, ops: 0, revenue: 0, customers: 0, lost: 0, autoOps: 0, rejected: 0, events: [] };
    const before = state.ops.length;
    for (let i = 0; i < n; i++) {
      const s = Shop.simulateDay(state);
      agg.days++;
      for (const st of Object.values(s.stores)) {
        agg.revenue += st.stats.revenue;
        agg.customers += st.stats.customers;
        for (const v of Object.values(st.stats.perSku)) agg.lost += v.lost;
      }
      agg.autoOps += s.autoOps.filter((o) => o.type === 'purchase').length;
      agg.rejected += s.autoOps.filter((o) => o.type === 'rejected').length;
      agg.events.push(...s.events);
      agg.last = s;
    }
    agg.toDay = state.day - 1;
    agg.ops = state.ops.length - before;
    return agg;
  };

  /* ---------- форматирование ---------- */

  Shop.fmtMoney = (n) => {
    const sign = n < 0 ? '−' : '';
    return sign + Math.abs(Math.round(n)).toLocaleString('ru-RU') + ' ₽';
  };
  Shop.fmtNum = (n) => Math.round(n).toLocaleString('ru-RU');

  function describeLines(lines) {
    return lines.map((l) => `${PRODUCT[l.sku].emoji} ${PRODUCT[l.sku].name} × ${l.qty}`).join(', ');
  }
  Shop.describeLines = describeLines;
})();
