/* Тесты игровой логики. Запуск: открыть tests/tests.html в браузере. */
(function () {
  const results = [];
  function test(name, fn) {
    try { fn(); results.push({ name, ok: true }); }
    catch (e) { results.push({ name, ok: false, err: e.message }); console.error(name, e); }
  }
  function eq(a, b, msg) { if (a !== b) throw new Error(`${msg || ''} ожидалось ${JSON.stringify(b)}, получено ${JSON.stringify(a)}`); }
  function assert(c, msg) { if (!c) throw new Error(msg || 'assert'); }

  const S = window.Shop;
  const fresh = () => S.newGame(42);

  test('Новая игра: стартовый капитал записан операцией', () => {
    const g = fresh();
    eq(g.cash, S.START_CASH);
    eq(g.ops.length, 1);
    eq(g.ops[0].type, 'capital');
  });

  test('Поставка увеличивает запас и уменьшает деньги', () => {
    const g = fresh();
    const r = S.purchase(g, 'S1', [{ sku: 'water', qty: 20 }]);
    assert(r.ok, r.error);
    eq(g.stores[0].stock.water, 20);
    eq(g.cash, S.START_CASH - 20 * 18 - 30);
    eq(r.op.lines[0].stockBefore, 0);
    eq(r.op.lines[0].stockAfter, 20);
  });

  test('Продажа уменьшает запас и увеличивает деньги', () => {
    const g = fresh();
    S.purchase(g, 'S1', [{ sku: 'water', qty: 10 }]);
    const cash = g.cash;
    const r = S.sell(g, 'S1', [{ sku: 'water', qty: 3 }]);
    assert(r.ok, r.error);
    eq(g.stores[0].stock.water, 7);
    eq(g.cash, cash + 3 * 40);
  });

  test('Нельзя продать товар, которого нет', () => {
    const g = fresh();
    const r = S.sell(g, 'S1', [{ sku: 'chips', qty: 1 }]);
    assert(!r.ok);
    eq(g.ops.length, 1, 'операция не должна появиться');
    S.purchase(g, 'S1', [{ sku: 'chips', qty: 2 }]);
    assert(!S.sell(g, 'S1', [{ sku: 'chips', qty: 3 }]).ok, 'больше остатка');
    eq(g.stores[0].stock.chips, 2);
  });

  test('Не хватает денег: заказ игрока отклонён, ничего не изменилось', () => {
    const g = fresh();
    const opsBefore = g.ops.length;
    const r = S.purchase(g, 'S1', [{ sku: 'choco', qty: 60 }]); // 2700 + 30 > 2000
    assert(!r.ok);
    assert(/Не хватает денег/.test(r.error));
    eq(g.cash, S.START_CASH);
    eq(g.stores[0].stock.choco, 0);
    eq(g.ops.length, opsBefore);
  });

  test('Не хватает денег: автозаказ урезается или пишется отказ', () => {
    const g = fresh();
    S.withdraw(g, 1950); // в кассе 50
    S.Automation.add(g, { storeId: 'all', sku: 'choco', mode: 'fixed', threshold: 5, qty: 10 });
    const ops = S.Automation.run(g);
    eq(ops.length, 1);
    eq(ops[0].type, 'rejected');
    eq(g.cash, 50);
  });

  test('Вместимость склада ограничивает поставку игрока', () => {
    const g = fresh();
    assert(!S.purchase(g, 'S1', [{ sku: 'gum', qty: 61 }]).ok);
  });

  test('Деньги владельца отделены от кассы', () => {
    const g = fresh();
    S.withdraw(g, 500);
    eq(g.cash, S.START_CASH - 500);
    eq(g.ownerPocket, 500);
    assert(!S.withdraw(g, 999999).ok);
  });

  test('Симуляция 30 дней: итоги сходятся с журналом', () => {
    const g = fresh();
    S.purchase(g, 'S1', [{ sku: 'water', qty: 40 }, { sku: 'chips', qty: 15 }]);
    S.Automation.add(g, { storeId: 'all', sku: 'all', mode: 'adaptive', coverDays: 3 });
    const agg = S.simulateDays(g, 30);
    assert(agg.ops > 500, 'должно быть много операций: ' + agg.ops);
    const rec = S.Ledger.reconcile(g);
    rec.checks.forEach((c) => assert(c.ok, c.name + ' ' + (c.detail || '')));
  });

  test('Детерминизм: одинаковый seed → одинаковый результат', () => {
    const a = fresh(), b = fresh();
    for (const g of [a, b]) { S.purchase(g, 'S1', [{ sku: 'water', qty: 30 }]); S.simulateDays(g, 5); }
    eq(a.cash, b.cash);
    eq(a.ops.length, b.ops.length);
  });

  test('Адаптация: прогноз движется к наблюдаемому спросу (EMA)', () => {
    const g = fresh();
    const ch = S.Adaptation.learn(g, 'S1', 1, { water: { sold: 10, lost: 5, demand: 15, priceRefused: 0 } });
    eq(ch[0].before, 5);
    eq(ch[0].after, 5 + 0.3 * (15 - 5));
  });

  test('Адаптация не меняет проведённые операции; сброс восстанавливает параметры', () => {
    const g = fresh();
    S.purchase(g, 'S1', [{ sku: 'water', qty: 40 }]);
    S.simulateDays(g, 5);
    const snapshot = JSON.stringify(g.ops);
    S.Adaptation.setParams(g, { alpha: 0.9 });
    S.Adaptation.reset(g);
    eq(JSON.stringify(g.ops), snapshot);
    eq(g.adaptation.params.alpha, 0.3);
    eq(S.Adaptation.forecast(g, 'S1', 'water'), 5);
    eq(g.adaptation.log.length, 0);
  });

  test('Адаптивное правило: порог зависит от прогноза', () => {
    const g = fresh();
    S.Automation.add(g, { storeId: 'all', sku: 'water', mode: 'adaptive', coverDays: 3 });
    const r = g.rules[0];
    const lv1 = S.Automation.levels(g, r, 'S1', 'water');
    g.adaptation.forecasts.S1.water.f = 20;
    const lv2 = S.Automation.levels(g, r, 'S1', 'water');
    eq(lv1.threshold, Math.ceil(5 * 1.5));
    eq(lv2.threshold, 30);
    assert(lv2.target > lv1.target);
  });

  test('Переход на этап «Магазин» только при выполнении условий', () => {
    const g = fresh();
    assert(!S.upgrade(g).ok);
    S._addOp(g, { type: 'capital', amount: 10000, note: 'тест' });
    S.purchase(g, 'S1', [{ sku: 'water', qty: 60 }]);
    while (S.Ledger.totals(g.ops).revenue < 8000) {
      S.purchase(g, 'S1', [{ sku: 'water', qty: 60 - g.stores[0].stock.water }]);
      S.sell(g, 'S1', [{ sku: 'water', qty: 60 }]);
    }
    const r = S.upgrade(g);
    assert(r.ok, r.error);
    eq(g.stage, 1);
    eq(g.stores[0].stock.bread, 0);
    assert(S.Ledger.reconcile(g).ok);
  });

  test('Лимит правил зависит от этапа', () => {
    const g = fresh();
    assert(S.Automation.add(g, { storeId: 'all', sku: 'water', mode: 'fixed', threshold: 3, qty: 10 }).ok);
    assert(!S.Automation.add(g, { storeId: 'all', sku: 'gum', mode: 'fixed', threshold: 3, qty: 10 }).ok);
  });

  test('Отчёт за период: результат = выручка − себестоимость − опер. расходы', () => {
    const g = fresh();
    S.purchase(g, 'S1', [{ sku: 'water', qty: 40 }, { sku: 'choco', qty: 10 }]);
    S.simulateDays(g, 3);
    const r = S.Ledger.periodReport(g, { from: 1, to: 3 });
    eq(r.operatingResult, r.revenue - r.cogs - r.rent - r.salary - r.deliveryFees);
    eq(r.cashEnd, g.cash);
  });

  // вывод
  const root = document.getElementById('out');
  const passed = results.filter((r) => r.ok).length;
  root.innerHTML = `<h2>${passed} / ${results.length} тестов пройдено</h2>` +
    results.map((r) => `<div class="${r.ok ? 'ok' : 'bad'}">${r.ok ? '✅' : '❌'} ${r.name}${r.err ? ' — ' + r.err : ''}</div>`).join('');
  window.TEST_RESULTS = { passed, total: results.length, failed: results.filter((r) => !r.ok) };
})();
