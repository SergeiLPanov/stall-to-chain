/* Адаптация: прогноз спроса по каждому товару в каждом магазине.
 *
 * Сигнал: «наблюдаемый спрос» за день = продано + упущено из-за нулевого остатка.
 *   (Отказы из-за высокой цены не считаются спросом — это реакция на цену.)
 *   Учёт упущенных продаж важен: если считать только продажи, при дефиците прогноз
 *   занижался бы, правило заказывало бы ещё меньше — и магазин застрял бы в дефиците.
 * Правило изменения: экспоненциальное сглаживание  f ← f + α · (наблюдение − f).
 * Начальные параметры: f = priorForecast (5 шт./день), α = 0.3, safety = 1.5.
 * Что меняется: пороги и объёмы адаптивных правил автозаказа + рекомендации в форме закупки.
 * Что НЕ меняется: проведённые операции. Адаптация влияет только на будущие решения.
 */
(function () {
  const Shop = (window.Shop = window.Shop || {});
  const LOG_CAP = 20000;

  const A = (Shop.Adaptation = {});

  A.ensure = function (state, storeId, sku) {
    const fc = (state.adaptation.forecasts[storeId] = state.adaptation.forecasts[storeId] || {});
    if (!fc[sku]) fc[sku] = { f: state.adaptation.params.priorForecast, n: 0 };
    return fc[sku];
  };

  A.forecast = (state, storeId, sku) => A.ensure(state, storeId, sku).f;

  /** Вечером после закрытия: обновить прогноз по итогам дня. Возвращает список изменений. */
  A.learn = function (state, storeId, day, perSku) {
    const { alpha } = state.adaptation.params;
    const changes = [];
    for (const [sku, st] of Object.entries(perSku)) {
      const rec = A.ensure(state, storeId, sku);
      const observed = st.sold + st.lost;
      const before = rec.f;
      rec.f = before + alpha * (observed - before);
      rec.n += 1;
      const entry = { day, storeId, sku, observed, sold: st.sold, lost: st.lost, before: round2(before), after: round2(rec.f) };
      state.adaptation.log.push(entry);
      changes.push(entry);
    }
    if (state.adaptation.log.length > LOG_CAP) state.adaptation.log.splice(0, state.adaptation.log.length - LOG_CAP);
    return changes;
  };

  /** Сколько заказать, чтобы хватило на days дней по прогнозу (с учётом текущего остатка). */
  A.recommendQty = function (state, storeId, sku, days = 3) {
    const store = Shop.storeById(state, storeId);
    const need = Math.ceil(A.forecast(state, storeId, sku) * days) - store.stock[sku];
    return Math.max(0, Math.min(need, Shop.stageOf(state).capacity - store.stock[sku]));
  };

  A.setParams = function (state, params) {
    const p = state.adaptation.params;
    if (params.alpha != null) {
      const a = Number(params.alpha);
      if (!(a >= 0 && a <= 1)) return { ok: false, error: 'α должна быть от 0 до 1' };
      p.alpha = a;
    }
    if (params.safety != null) {
      const s = Number(params.safety);
      if (!(s >= 1 && s <= 4)) return { ok: false, error: 'Страховой коэффициент — от 1 до 4' };
      p.safety = s;
    }
    return { ok: true, message: `Параметры адаптации: α = ${p.alpha}, страховой коэффициент = ${p.safety}` };
  };

  /** Сброс: параметры по умолчанию, прогнозы = априорные, журнал обучения очищается.
   * Операции, остатки и деньги не трогаются. */
  A.reset = function (state) {
    const ad = state.adaptation;
    ad.params = JSON.parse(JSON.stringify(Shop.ADAPT_DEFAULTS));
    for (const store of state.stores) {
      ad.forecasts[store.id] = {};
      for (const p of Shop.unlockedProducts(state)) A.ensure(state, store.id, p.sku);
    }
    ad.log = [];
    ad.resetCount = (ad.resetCount || 0) + 1;
    ad.resetDay = state.day;
    return { ok: true, message: 'Адаптация сброшена: прогнозы снова 5 шт./день, параметры по умолчанию. Операции не изменены.' };
  };

  function round2(x) { return Math.round(x * 100) / 100; }
})();
