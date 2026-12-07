/* Отчёты, фильтрация и сверка. Всё считается из журнала операций — единственного источника правды.
 *
 * Результат за период (операционный):
 *   выручка − себестоимость проданного − (аренда + зарплата + доставка)
 * Закупка товара НЕ расход периода: деньги превращаются в запас и становятся расходом
 * (себестоимостью) только когда товар продан. Себестоимость — по средней цене закупки.
 * Инвестиции (переезд, новые точки) и деньги, забранные владельцем, в результат не входят —
 * они показаны отдельно в движении денег.
 */
(function () {
  const Shop = (window.Shop = window.Shop || {});
  const L = (Shop.Ledger = {});

  L.TYPE_LABELS = {
    capital: 'Капитал', purchase: 'Поставка', sale: 'Продажа', expense: 'Расход',
    investment: 'Инвестиция', withdrawal: 'Владельцу', rejected: 'Отказ', price: 'Цена',
  };
  L.SOURCE_LABELS = { player: 'Игрок', customer: 'Покупатель', auto: 'Автоматизация', system: 'Система' };
  L.CATEGORY_LABELS = { rent: 'аренда', salary: 'зарплата' };

  function emptyTotals() {
    return {
      revenue: 0, cogs: 0, unitsSold: 0, unitsBought: 0, purchasesGoods: 0, deliveryFees: 0,
      rent: 0, salary: 0, investments: 0, withdrawals: 0, capital: 0, net: 0, count: 0,
      sales: 0, purchases: 0, autoPurchases: 0, rejected: 0,
    };
  }

  function accumulate(t, op) {
    t.count++;
    t.net += op.amount;
    switch (op.type) {
      case 'sale':
        t.sales++;
        t.revenue += op.amount;
        for (const l of op.lines) { t.cogs += l.qty * l.unitCost; t.unitsSold += l.qty; }
        break;
      case 'purchase':
        t.purchases++;
        if (op.source === 'auto') t.autoPurchases++;
        t.purchasesGoods += op.goods;
        t.deliveryFees += op.fee;
        for (const l of op.lines) t.unitsBought += l.qty;
        break;
      case 'expense':
        t[op.category] += -op.amount;
        break;
      case 'investment': t.investments += -op.amount; break;
      case 'withdrawal': t.withdrawals += -op.amount; break;
      case 'capital': t.capital += op.amount; break;
      case 'rejected': t.rejected++; break;
    }
    return t;
  }

  L.totals = (ops) => ops.reduce(accumulate, emptyTotals());

  L.periodReport = function (state, { from = 1, to = state.day, storeId = 'all' } = {}) {
    const ops = state.ops.filter((o) => o.day >= from && o.day <= to && (storeId === 'all' || o.storeId === storeId));
    const t = L.totals(ops);
    const opex = t.rent + t.salary + t.deliveryFees;
    const gross = t.revenue - t.cogs;
    const r = Object.assign(t, {
      from, to, storeId, opex, gross,
      operatingResult: gross - opex,
      margin: t.revenue ? (gross - opex) / t.revenue : 0,
    });
    if (storeId === 'all') {
      // деньги на начало и конец периода берём из соседних операций
      const firstIdx = state.ops.findIndex((o) => o.day >= from);
      r.cashStart = firstIdx <= 0 ? (firstIdx === 0 ? state.ops[0].cashBefore : state.cash) : state.ops[firstIdx - 1].cashAfter;
      const last = [...state.ops].reverse().find((o) => o.day <= to);
      r.cashEnd = last ? last.cashAfter : r.cashStart;
    }
    return r;
  };

  /** Сравнение магазинов сети за период */
  L.storesReport = (state, range) => state.stores.map((s) => Object.assign({ store: s }, L.periodReport(state, Object.assign({}, range, { storeId: s.id }))));

  /** Полная сверка: пересчитать деньги и остатки из операций и сравнить с текущим состоянием. */
  L.reconcile = function (state) {
    const checks = [];
    const sum = state.ops.reduce((s, o) => s + o.amount, 0);
    checks.push({ name: 'Деньги бизнеса = сумма всех операций', expected: state.cash, actual: sum, ok: sum === state.cash, money: true });

    let chainBreak = null;
    let prev = 0;
    for (const o of state.ops) {
      if (o.cashBefore !== prev || o.cashAfter !== o.cashBefore + o.amount) { chainBreak = o.id; break; }
      prev = o.cashAfter;
    }
    checks.push({ name: 'Цепочка «деньги до → после» без разрывов', ok: chainBreak === null, detail: chainBreak ? `разрыв в операции #${chainBreak}` : `${state.ops.length} операций` });

    const withdrawn = -state.ops.filter((o) => o.type === 'withdrawal').reduce((s, o) => s + o.amount, 0);
    checks.push({ name: 'Карман владельца = сумма изъятий', expected: state.ownerPocket, actual: withdrawn, ok: withdrawn === state.ownerPocket, money: true });

    let amountErr = null;
    for (const o of state.ops) {
      if (o.type === 'sale') {
        const s = o.lines.reduce((a, l) => a + l.qty * l.unitPrice, 0);
        if (s !== o.amount) { amountErr = o.id; break; }
      } else if (o.type === 'purchase') {
        const s = o.lines.reduce((a, l) => a + l.qty * l.unitPrice, 0);
        if (s !== o.goods || -o.amount !== o.goods + o.fee) { amountErr = o.id; break; }
      }
    }
    checks.push({ name: 'Сумма каждой операции = Σ количество × цена', ok: amountErr === null, detail: amountErr ? `ошибка в #${amountErr}` : 'все продажи и поставки' });

    // Остатки: Σ поставок − Σ продаж по каждому товару каждого магазина
    const calc = {};
    let negative = null;
    for (const o of state.ops) {
      if (o.type !== 'sale' && o.type !== 'purchase') continue;
      const sign = o.type === 'purchase' ? 1 : -1;
      for (const l of o.lines) {
        const k = o.storeId + ':' + l.sku;
        calc[k] = (calc[k] || 0) + sign * l.qty;
        if (l.stockAfter < 0 || l.stockAfter !== l.stockBefore + sign * l.qty) negative = o.id;
      }
    }
    let stockMismatch = [];
    let units = 0;
    for (const s of state.stores) {
      for (const [sku, qty] of Object.entries(s.stock)) {
        units += qty;
        const c = calc[s.id + ':' + sku] || 0;
        if (c !== qty) stockMismatch.push(`${s.name}/${Shop.PRODUCT[sku].name}: склад ${qty}, по журналу ${c}`);
      }
    }
    checks.push({ name: 'Остатки = поставки − продажи (по каждому товару)', ok: !stockMismatch.length, detail: stockMismatch.length ? stockMismatch.join('; ') : `${units} шт. на складах совпадают` });
    checks.push({ name: 'Ни одна продажа не увела остаток в минус', ok: negative === null, detail: negative ? `операция #${negative}` : 'проверены все строки' });

    const t = L.totals(state.ops);
    const balance = t.capital + t.revenue - t.purchasesGoods - t.deliveryFees - t.rent - t.salary - t.investments - t.withdrawals;
    checks.push({ name: 'Капитал + выручка − закупки − доставка − аренда − зарплата − инвестиции − изъятия = деньги', expected: state.cash, actual: balance, ok: balance === state.cash, money: true });

    return { ok: checks.every((c) => c.ok), checks, totals: t };
  };

  /* ---------- фильтрация журнала ---------- */

  L.filterOps = function (state, f) {
    const q = (f.q || '').trim().toLowerCase();
    const dayFrom = f.dayFrom ? Number(f.dayFrom) : -Infinity;
    const dayTo = f.dayTo ? Number(f.dayTo) : Infinity;
    return state.ops.filter((o) => {
      if (f.type && f.type !== 'all' && o.type !== f.type) return false;
      if (f.storeId && f.storeId !== 'all' && o.storeId !== f.storeId) return false;
      if (f.source && f.source !== 'all' && o.source !== f.source) return false;
      if (f.sku && f.sku !== 'all' && !o.lines.some((l) => l.sku === f.sku)) return false;
      if (o.day < dayFrom || o.day > dayTo) return false;
      if (q) {
        const hay = (o.note + ' #' + o.id + ' ' + o.lines.map((l) => Shop.PRODUCT[l.sku].name).join(' ') + ' ' + L.TYPE_LABELS[o.type]).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  };

  L.toCSV = function (state, ops) {
    const storeName = (id) => (id ? (Shop.storeById(state, id) || {}).name : 'Бизнес');
    const rows = [['id', 'day', 'type', 'store', 'source', 'items', 'amount', 'cash_before', 'cash_after', 'note']];
    for (const o of ops) {
      rows.push([
        o.id, o.day, o.type, storeName(o.storeId), o.source,
        o.lines.map((l) => `${l.sku}:${l.qty}@${l.unitPrice}`).join(' '),
        o.amount, o.cashBefore, o.cashAfter, o.note,
      ]);
    }
    return rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  };
})();
