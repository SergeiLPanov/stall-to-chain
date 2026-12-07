/* Правила автоматизации: автозаказ при низком остатке.
 *
 * mode 'fixed':    если остаток ≤ threshold → заказать qty шт.
 * mode 'adaptive': порог и объём считаются из прогноза спроса (adaptation.js):
 *                  порог = ⌈прогноз × safety⌉ — запас на завтра с подушкой,
 *                  заказ до уровня ⌈прогноз × coverDays⌉ (не меньше порога + 1).
 * Правила проверяются вечером после закрытия, по порядку. Один товар в одном магазине
 * за вечер заказывается не более одного раза. Все товары одного правила в одном магазине
 * едут одной поставкой (одна плата за доставку).
 */
(function () {
  const Shop = (window.Shop = window.Shop || {});
  const AU = (Shop.Automation = {});

  AU.validate = function (state, r) {
    if (r.mode === 'fixed') {
      if (!(Number.isInteger(r.threshold) && r.threshold >= 0)) return 'Порог — целое число ≥ 0';
      if (!(Number.isInteger(r.qty) && r.qty > 0)) return 'Объём заказа — целое число > 0';
    } else if (r.mode === 'adaptive') {
      if (!(Number.isInteger(r.coverDays) && r.coverDays >= 1 && r.coverDays <= 14)) return 'Запас на дней — от 1 до 14';
    } else return 'Неизвестный режим';
    return null;
  };

  AU.add = function (state, rule) {
    const max = Shop.stageOf(state).maxRules;
    if (state.rules.length >= max) {
      return { ok: false, error: `На этапе «${Shop.stageOf(state).name}» доступно правил: ${max}. Развивайте бизнес, чтобы открыть больше.` };
    }
    const err = AU.validate(state, rule);
    if (err) return { ok: false, error: err };
    const r = Object.assign({ id: state.nextRuleId++, enabled: true, triggers: 0, lastDay: null, createdDay: state.day }, rule);
    state.rules.push(r);
    return { ok: true, rule: r, message: `Правило «${AU.describe(state, r)}» создано. Проверка — каждый вечер после закрытия.` };
  };

  AU.remove = function (state, id) {
    state.rules = state.rules.filter((r) => r.id !== id);
    return { ok: true, message: 'Правило удалено. Уже сделанные им заказы остаются в журнале.' };
  };

  AU.toggle = function (state, id) {
    const r = state.rules.find((x) => x.id === id);
    r.enabled = !r.enabled;
    return { ok: true, message: `Правило ${r.enabled ? 'включено' : 'выключено'}` };
  };

  AU.describe = function (state, r) {
    const what = r.sku === 'all' ? 'любой товар' : Shop.PRODUCT[r.sku].name;
    const where = r.storeId === 'all' ? 'все точки' : (Shop.storeById(state, r.storeId) || {}).name || r.storeId;
    if (r.mode === 'fixed') return `${what} (${where}): остаток ≤ ${r.threshold} → заказать ${r.qty} шт.`;
    return `${what} (${where}): адаптивно, запас на ${r.coverDays} дн. по прогнозу`;
  };

  /** Порог и целевой уровень для товара по правилу. basis — объяснение для журнала. */
  AU.levels = function (state, r, storeId, sku) {
    if (r.mode === 'fixed') return { threshold: r.threshold, qtyFor: () => r.qty, basis: `порог ${r.threshold}` };
    const f = Shop.Adaptation.forecast(state, storeId, sku);
    const safety = state.adaptation.params.safety;
    const threshold = Math.ceil(f * safety);
    const target = Math.max(threshold + 1, Math.ceil(f * r.coverDays));
    return {
      threshold, target, forecast: f,
      qtyFor: (stock) => target - stock,
      basis: `прогноз ${f.toFixed(1)}/день × ${safety} → порог ${threshold}, цель ${target}`,
    };
  };

  AU.run = function (state) {
    const ops = [];
    const orderedTonight = new Set(); // storeId:sku
    for (const r of state.rules) {
      if (!r.enabled) continue;
      const stores = r.storeId === 'all' ? state.stores : state.stores.filter((s) => s.id === r.storeId);
      const skus = r.sku === 'all' ? Shop.unlockedProducts(state).map((p) => p.sku) : [r.sku];
      for (const store of stores) {
        const items = [];
        const reasons = [];
        for (const sku of skus) {
          const key = store.id + ':' + sku;
          if (orderedTonight.has(key)) continue;
          const lv = AU.levels(state, r, store.id, sku);
          const stock = store.stock[sku];
          if (stock > lv.threshold) continue;
          const qty = lv.qtyFor(stock);
          if (qty <= 0) continue;
          items.push({ sku, qty });
          orderedTonight.add(key);
          reasons.push(`${Shop.PRODUCT[sku].emoji} остаток ${stock} ≤ ${lv.threshold} (${lv.basis})`);
        }
        if (!items.length) continue;
        const res = Shop.purchase(state, store.id, items, {
          source: 'auto', ruleId: r.id,
          note: `Правило #${r.id}: ${reasons.join('; ')}`,
        });
        if (res.op) {
          res.op.ruleMode = r.mode;
          ops.push(res.op);
          r.triggers++;
          r.lastDay = state.day;
        }
      }
    }
    return ops;
  };
})();
