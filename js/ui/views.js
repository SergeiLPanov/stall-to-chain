/* Экраны игры (вкладки) и обработчики действий игрока. */
(function () {
  const Shop = (window.Shop = window.Shop || {});
  const UI = Shop.UI;
  const { PRODUCT } = Shop;
  const L = () => Shop.Ledger;
  const esc = (s) => UI.esc(s);
  const money = (n) => Shop.fmtMoney(n);
  const num = (n) => Shop.fmtNum(n);
  const V = (Shop.Views = {});

  const st = () => UI.state;
  const curStore = () => Shop.storeById(st(), UI.storeId);
  const signed = (n) => `<span class="${n > 0 ? 'pos' : n < 0 ? 'neg' : 'muted'}">${n > 0 ? '+' : ''}${money(n)}</span>`;

  function storeChips(withAll = false, current = UI.storeId, action = 'store') {
    const s = st();
    if (s.stores.length < 2 && !withAll) return '';
    const items = (withAll ? [{ id: 'all', name: 'Вся сеть' }] : []).concat(s.stores);
    if (items.length < 2) return '';
    return `<div class="store-switch">${items.map((x) => `<button class="chip ${current === x.id ? 'active' : ''}" data-action="${action}" data-id="${x.id}">${x.id === 'all' ? '🏙️' : '🏪'} ${esc(x.name)}</button>`).join('')}</div>`;
  }

  const typeBadge = (t) => `<span class="badge-t t-${t}">${L().TYPE_LABELS[t]}</span>`;
  const storeName = (id) => (id ? esc((Shop.storeById(st(), id) || {}).name || id) : '<span class="muted">Бизнес</span>');

  function linesHtml(op, withStock = true) {
    if (!op.lines.length) return '<span class="muted">—</span>';
    return op.lines.map((l) => {
      const p = PRODUCT[l.sku];
      if (op.type === 'price') return `${p.emoji} ${p.name}: ${l.oldPrice} → ${l.unitPrice} ₽`;
      if (op.type === 'rejected') return `${p.emoji} ${p.name} × ${l.wanted} <span class="muted">(не заказано)</span>`;
      const stock = withStock ? ` <span class="muted">[${l.stockBefore}→${l.stockAfter}]</span>` : '';
      return `${p.emoji} ${p.name} × ${l.qty}${stock}`;
    }).join('<br>');
  }

  function sumPerSku(storeId) {
    const res = {};
    for (const d of st().daily) {
      if (storeId !== 'all' && d.storeId !== storeId) continue;
      for (const [sku, v] of Object.entries(d.perSku)) {
        const r = (res[sku] = res[sku] || { sold: 0, lost: 0, priceRefused: 0 });
        r.sold += v.sold; r.lost += v.lost; r.priceRefused += v.priceRefused;
      }
    }
    return res;
  }

  /* ================= МИР ================= */
  V.world = function () {
    const s = st();
    const store = curStore();
    const stage = Shop.stageOf(s);
    const products = Shop.unlockedProducts(s);
    const slots = products.map((p) => {
      const q = store.stock[p.sku];
      const f = Shop.Adaptation.forecast(s, store.id, p.sku);
      const cls = q === 0 ? 'out' : q <= Math.max(3, Math.ceil(f)) ? 'low' : '';
      return `<div class="slot ${cls}" data-sku="${p.sku}" title="${p.name}: ${q} шт., цена ${store.prices[p.sku]} ₽, прогноз ${f.toFixed(1)}/день">
        <div class="e">${p.emoji}</div><div class="q">${q}</div><div class="bar"><i style="width:${Math.min(100, (q / stage.capacity) * 100)}%"></i></div></div>`;
    }).join('');
    const events = s.events.map((e) => `📰 ${e.title}: ${e.text} · до дня ${e.untilDay}`).join('<br>');
    const others = s.stores.length - 1;

    return `
      ${storeChips()}
      <div class="grid-world">
        <div class="stack">
          <div class="scene" aria-label="Сцена магазина">
            <div class="sun">☀️</div><div class="clouds">☁️ &nbsp;&nbsp;&nbsp;&nbsp; ☁️</div>
            ${events ? `<div class="event-banner">${events}</div>` : ''}
            ${others ? `<div class="bg-stores" title="Другие точки сети">${'🏪'.repeat(others)}</div>` : ''}
            <div class="building stage-${s.stage}">
              <div class="roof"></div>
              <div class="sign">${stage.icon} ${esc(store.name)}</div>
              <div class="body"><div class="shelf">${slots}</div><div class="counter"></div></div>
            </div>
            <div class="road"></div>
            <div class="lane"></div>
          </div>
          ${onboarding()}
          ${lastDayCard()}
        </div>
        <div class="stack">
          ${buyCard()}
          ${sellCard()}
          ${withdrawCard()}
          ${feedCard()}
        </div>
      </div>`;
  };

  function onboarding() {
    const s = st();
    const hasBuy = s.ops.some((o) => o.type === 'purchase');
    const hasDay = s.day > 1;
    const hasRule = s.rules.length > 0;
    const hasBig = s.day > 8;
    if (hasBuy && hasDay && hasRule && hasBig) return '';
    const step = (done, text) => `<div>${done ? '✅' : '⬜'} ${text}</div>`;
    return `<div class="card hint"><h3>👋 С чего начать</h3>
      ${step(hasBuy, 'Закажите поставку товара (справа) — склад ларька пуст')}
      ${step(hasDay, 'Нажмите <b>▶ Провести день</b> — придут покупатели')}
      ${step(hasRule, 'Создайте правило во вкладке <b>🤖 Автоматизация</b> — заказ при низком остатке')}
      ${step(hasBig, 'Сгенерируйте поток операций: <b>⏩ 7 дней</b> или <b>⏩ 30 дней</b>, затем сверьте итоги')}
    </div>`;
  }

  function lastDayCard() {
    const s = st();
    const day = s.day - 1;
    const d = s.daily.find((x) => x.day === day && x.storeId === UI.storeId);
    if (!d) return `<div class="card"><h3>🌙 Итоги дня</h3><div class="empty">День ещё не проводили. Закупите товар и нажмите «▶ Провести день».</div></div>`;
    const lostList = Object.entries(d.perSku).filter(([, v]) => v.lost > 0).map(([k, v]) => `${PRODUCT[k].emoji}×${v.lost}`);
    const priceList = Object.entries(d.perSku).filter(([, v]) => v.priceRefused > 0).map(([k, v]) => `${PRODUCT[k].emoji}×${v.priceRefused}`);
    const autos = s.ops.filter((o) => o.day === day && o.storeId === UI.storeId && o.source === 'auto');
    const changes = s.adaptation.log.filter((x) => x.day === day && x.storeId === UI.storeId)
      .sort((a, b) => Math.abs(b.after - b.before) - Math.abs(a.after - a.before)).slice(0, 3);
    return `<div class="card"><h3>🌙 Итоги дня ${day}</h3>
      <div class="stats">
        <div class="stat"><div class="v">${d.customers}</div><div class="l">покупателей</div></div>
        <div class="stat"><div class="v">${d.receipts}</div><div class="l">чеков</div></div>
        <div class="stat"><div class="v ${d.leftEmpty ? 'neg' : ''}">${d.leftEmpty}</div><div class="l">ушли ни с чем</div></div>
        <div class="stat"><div class="v pos">${money(d.revenue)}</div><div class="l">выручка</div></div>
        <div class="stat"><div class="v neg">${money(-d.expenses)}</div><div class="l">аренда и зарплата</div></div>
      </div>
      ${lostList.length ? `<p class="neg">🙁 Не хватило товара: ${lostList.join(' ')} — это упущенная выручка. Модель спроса учтёт этот спрос.</p>` : '<p class="pos">👍 Товара хватило всем.</p>'}
      ${priceList.length ? `<p class="muted">💸 Отказались из-за цены: ${priceList.join(' ')}</p>` : ''}
      ${autos.length ? `<p><b>🤖 Автоматизация сработала вечером:</b></p>${autos.map((o) => `<div class="feed-item"><span>${o.type === 'rejected' ? '⛔' : '🚚'}</span><span>${linesHtml(o)}<br><small>${esc(o.note)}</small></span><span class="amt">${signed(o.amount)}</span></div>`).join('')}` : ''}
      ${changes.length ? `<p class="explain" style="margin-top:8px">🧠 Прогноз спроса обновлён: ${changes.map((c) => `${PRODUCT[c.sku].emoji} ${c.before}→<b>${c.after}</b> (спрос ${c.observed})`).join(', ')}</p>` : ''}
    </div>`;
  }

  function productOptions(selected, filterFn = () => true, label = (p) => `${p.emoji} ${p.name}`) {
    return Shop.unlockedProducts(st()).filter(filterFn).map((p) => `<option value="${p.sku}" ${p.sku === selected ? 'selected' : ''}>${label(p)}</option>`).join('');
  }

  function buyCard() {
    const f = UI.forms.buy;
    const store = curStore();
    if (!store.stock.hasOwnProperty(f.sku)) f.sku = Shop.unlockedProducts(st())[0].sku;
    const reco = Shop.Adaptation.recommendQty(st(), store.id, f.sku, 3);
    return `<div class="card"><h3>🚚 Поставка</h3>
      <div class="form-row">
        <label class="field">Товар<select data-bind="buy.sku" data-live="render">${productOptions(f.sku, undefined, (p) => `${p.emoji} ${p.name} — ${p.cost} ₽/шт · есть ${store.stock[p.sku]}`)}</select></label>
        <label class="field">Количество<input type="number" min="1" step="1" value="${f.qty}" data-bind="buy.qty" data-live="preview"></label>
      </div>
      <div class="preview" id="buy-preview">${buyPreview()}</div>
      <div class="row" style="margin-top:8px">
        <button class="btn primary" data-action="buy">Заказать и принять</button>
        ${reco > 0 ? `<button class="btn sm ghost" data-action="buy-reco" data-qty="${reco}" title="Прогноз × 3 дня − остаток">🧠 по прогнозу: ${reco} шт.</button>` : ''}
      </div></div>`;
  }

  function buyPreview() {
    const s = st(), f = UI.forms.buy, store = curStore(), stage = Shop.stageOf(s);
    const p = PRODUCT[f.sku];
    const qty = Number(f.qty);
    if (!Number.isInteger(qty) || qty <= 0) return '<span class="err">Введите целое количество</span>';
    const goods = qty * p.cost, total = goods + stage.deliveryFee;
    const free = stage.capacity - store.stock[f.sku];
    if (qty > free) return `<span class="neg">⛔ Места на складе только на ${free} шт. (вместимость ${stage.capacity})</span>`;
    const base = `${qty} × ${p.cost} ₽ + доставка ${stage.deliveryFee} ₽ = <b>${money(total)}</b>. Остаток ${store.stock[f.sku]} → <b>${store.stock[f.sku] + qty}</b>.`;
    if (total > s.cash) return `<span class="neg">⛔ ${base} Не хватает ${money(total - s.cash)} — заказ будет отклонён, ничего не изменится.</span>`;
    return `${base} Касса ${money(s.cash)} → <b>${money(s.cash - total)}</b>.`;
  }

  function sellCard() {
    const f = UI.forms.sell;
    const store = curStore();
    if (!store.stock.hasOwnProperty(f.sku)) f.sku = Shop.unlockedProducts(st())[0].sku;
    return `<div class="card"><h3>💰 Продажа покупателю у прилавка</h3>
      <div class="form-row">
        <label class="field">Товар<select data-bind="sell.sku" data-live="render">${productOptions(f.sku, undefined, (p) => `${p.emoji} ${p.name} — ${store.prices[p.sku]} ₽ · есть ${store.stock[p.sku]}`)}</select></label>
        <label class="field">Количество<input type="number" min="1" step="1" value="${f.qty}" data-bind="sell.qty" data-live="preview"></label>
      </div>
      <div class="preview" id="sell-preview">${sellPreview()}</div>
      <div class="row" style="margin-top:8px"><button class="btn green" data-action="sell">Продать</button>
      <small>Остальных покупателей обслуживает продавец в течение дня.</small></div></div>`;
  }

  function sellPreview() {
    const s = st(), f = UI.forms.sell, store = curStore();
    const p = PRODUCT[f.sku], qty = Number(f.qty), have = store.stock[f.sku];
    if (!Number.isInteger(qty) || qty <= 0) return '<span class="err">Введите целое количество</span>';
    if (qty > have) return `<span class="neg">⛔ На складе только ${have} шт. «${p.name}» — продать ${qty} нельзя.</span>`;
    const sum = qty * store.prices[f.sku];
    return `${qty} × ${store.prices[f.sku]} ₽ = <b>${money(sum)}</b>. Остаток ${have} → <b>${have - qty}</b>. Касса ${money(s.cash)} → <b>${money(s.cash + sum)}</b>.`;
  }

  function withdrawCard() {
    return `<div class="card"><h3>👛 Забрать деньги себе</h3>
      <div class="form-row">
        <label class="field">Сумма, ₽<input type="number" min="1" step="1" value="${UI.forms.withdraw.amount}" data-bind="withdraw.amount" data-live="preview"></label>
        <button class="btn" data-action="withdraw">Забрать</button>
      </div>
      <div class="preview" id="wd-preview">${wdPreview()}</div></div>`;
  }

  function wdPreview() {
    const s = st(), a = Number(UI.forms.withdraw.amount);
    if (!Number.isInteger(a) || a <= 0) return '<span class="err">Введите сумму</span>';
    if (a > s.cash) return `<span class="neg">⛔ В кассе только ${money(s.cash)}</span>`;
    return `Касса ${money(s.cash)} → <b>${money(s.cash - a)}</b>, карман ${money(s.ownerPocket)} → <b>${money(s.ownerPocket + a)}</b>. Это не расход бизнеса и не влияет на результат.`;
  }

  V.updatePreviews = function () {
    const set = (id, fn) => { const el = document.getElementById(id); if (el) el.innerHTML = fn(); };
    set('buy-preview', buyPreview);
    set('sell-preview', sellPreview);
    set('wd-preview', wdPreview);
  };

  function feedCard() {
    const s = st();
    const items = [];
    for (let i = s.ops.length - 1; i >= 0 && items.length < 12; i--) {
      const o = s.ops[i];
      if (o.storeId && o.storeId !== UI.storeId) continue;
      items.push(o);
    }
    const icon = { sale: '🛒', purchase: '🚚', expense: '🧾', investment: '🏗️', withdrawal: '👛', rejected: '⛔', capital: '🏦', price: '🏷️' };
    return `<div class="card"><h3>🧾 Последние операции <span class="spacer"></span><button class="btn sm ghost" data-action="goto" data-tab="ops">Все →</button></h3>
      <div class="feed">${items.map((o) => `<div class="feed-item"><span>${icon[o.type]}</span>
        <span>${o.source === 'auto' ? '<span class="src-auto">🤖 </span>' : ''}${o.type === 'sale' || o.type === 'purchase' ? linesHtml(o) : esc(o.note)}<br><small>#${o.id} · день ${o.day} · касса ${money(o.cashAfter)}</small></span>
        <span class="amt">${o.amount ? signed(o.amount) : ''}</span></div>`).join('')}</div></div>`;
  }

  /* ================= ТОВАРЫ ================= */
  V.goods = function () {
    const s = st(), store = curStore(), stage = Shop.stageOf(s);
    const g = UI.goodsFilter;
    const totals = sumPerSku(store.id);
    const q = g.q.trim().toLowerCase();
    const rows = Shop.unlockedProducts(s).filter((p) => {
      const qty = store.stock[p.sku];
      const f = Shop.Adaptation.forecast(s, store.id, p.sku);
      if (q && !p.name.toLowerCase().includes(q)) return false;
      if (g.status === 'out' && qty > 0) return false;
      if (g.status === 'low' && !(qty > 0 && qty <= Math.ceil(f * 1.5))) return false;
      if (g.status === 'ok' && qty <= Math.ceil(f * 1.5)) return false;
      return true;
    });
    const multi = s.stores.length > 1;
    return `
      ${storeChips()}
      <div class="row" style="margin-bottom:12px">
        <h2>📦 Товары — ${esc(store.name)}</h2><span class="spacer"></span>
        <input type="search" placeholder="🔍 Поиск товара" style="max-width:220px" value="${esc(g.q)}" data-bind="goodsFilter.q" data-live="render">
        <select style="max-width:200px" data-bind="goodsFilter.status">
          ${[['all', 'Все остатки'], ['out', 'Нет в наличии'], ['low', 'Заканчиваются'], ['ok', 'Достаточно']].map(([v, l]) => `<option value="${v}" ${g.status === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>Товар</th><th>Остаток / ${stage.capacity}</th><th class="num">Закупка</th><th class="num">Ср. себест.</th><th>Цена продажи</th><th class="num">Наценка</th><th class="num">Прогноз / день</th><th class="num">Хватит на</th><th class="num">Продано</th><th class="num">Упущено</th><th></th></tr></thead>
        <tbody>${rows.map((p) => {
          const qty = store.stock[p.sku], f = Shop.Adaptation.forecast(s, store.id, p.sku);
          const cls = qty === 0 ? 'out' : qty <= Math.ceil(f * 1.5) ? 'low' : '';
          const t = totals[p.sku] || { sold: 0, lost: 0 };
          const price = store.prices[p.sku];
          const markup = Math.round((price / store.avgCost[p.sku] - 1) * 100);
          const reco = Shop.Adaptation.recommendQty(s, store.id, p.sku, 3);
          return `<tr>
            <td><b>${p.emoji} ${p.name}</b></td>
            <td><div class="stockbar ${cls}"><div class="track"><i style="width:${(qty / stage.capacity) * 100}%"></i></div><b class="mono">${qty}</b></div></td>
            <td class="num">${p.cost} ₽</td>
            <td class="num">${Math.round(store.avgCost[p.sku])} ₽</td>
            <td><div class="row" style="flex-wrap:nowrap"><input class="price-input" type="number" min="1" id="price-${p.sku}" value="${price}"><button class="btn sm" data-action="set-price" data-sku="${p.sku}">OK</button></div>
              <small class="muted">рынок ${p.refPrice} ₽</small></td>
            <td class="num ${markup < 0 ? 'neg' : ''}">${markup}%</td>
            <td class="num">${f.toFixed(1)}</td>
            <td class="num">${f > 0 ? (qty / f).toFixed(1) + ' дн.' : '—'}</td>
            <td class="num">${num(t.sold)}</td>
            <td class="num ${t.lost ? 'neg' : ''}">${num(t.lost)}</td>
            <td>${reco > 0 ? `<button class="btn sm" data-action="quick-order" data-sku="${p.sku}" data-qty="${reco}">🚚 +${reco}</button>` : ''}</td>
          </tr>`;
        }).join('') || `<tr><td colspan="11" class="empty">Ничего не найдено</td></tr>`}</tbody>
      </table></div>
      ${multi ? `<label class="row" style="margin-top:10px"><input type="checkbox" id="price-all"> Менять цену во всех точках сети</label>` : ''}
      <p class="explain" style="margin-top:10px"><b>Прогноз / день</b> — обученная оценка спроса (см. «🧠 Адаптация»). <b>Хватит на</b> = остаток ÷ прогноз.
      <b>Упущено</b> — штуки, которые покупатели хотели, но их не было на складе. Цена выше рыночной снижает долю покупателей, согласных купить: доля = (рынок / цена)².
      Кнопка 🚚 заказывает до уровня «прогноз × 3 дня».</p>`;
  };

  /* ================= ОПЕРАЦИИ ================= */
  const PAGE = 50;
  V.ops = function () {
    const s = st(), f = UI.opsFilter;
    const list = L().filterOps(s, f).reverse();
    const pages = Math.max(1, Math.ceil(list.length / PAGE));
    UI.opsPage = Math.min(UI.opsPage, pages - 1);
    const page = list.slice(UI.opsPage * PAGE, (UI.opsPage + 1) * PAGE);
    const t = L().totals(list);
    const inflow = list.reduce((a, o) => a + Math.max(0, o.amount), 0);
    const outflow = list.reduce((a, o) => a + Math.min(0, o.amount), 0);
    const opt = (pairs, cur) => pairs.map(([v, l]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`).join('');

    return `
      <div class="row" style="margin-bottom:12px"><h2>🧾 Журнал операций</h2><span class="muted">${num(s.ops.length)} всего, найдено ${num(list.length)}</span>
        <span class="spacer"></span><button class="btn sm" data-action="ops-reset">Сбросить фильтры</button><button class="btn sm" data-action="export-csv">⬇️ CSV</button></div>
      <div class="filters">
        <label class="field search">Поиск<input type="search" placeholder="№, товар, комментарий…" value="${esc(f.q)}" data-bind="opsFilter.q" data-live="render"></label>
        <label class="field">Тип<select data-bind="opsFilter.type">${opt([['all', 'Все']].concat(Object.entries(L().TYPE_LABELS)), f.type)}</select></label>
        <label class="field">Магазин<select data-bind="opsFilter.storeId">${opt([['all', 'Все']].concat(s.stores.map((x) => [x.id, x.name])), f.storeId)}</select></label>
        <label class="field">Источник<select data-bind="opsFilter.source">${opt([['all', 'Все']].concat(Object.entries(L().SOURCE_LABELS)), f.source)}</select></label>
        <label class="field">Товар<select data-bind="opsFilter.sku">${opt([['all', 'Все']].concat(Shop.unlockedProducts(s).map((p) => [p.sku, p.emoji + ' ' + p.name])), f.sku)}</select></label>
        <label class="field">День с<input type="number" min="1" value="${esc(f.dayFrom)}" data-bind="opsFilter.dayFrom" data-live="render"></label>
        <label class="field">по<input type="number" min="1" value="${esc(f.dayTo)}" data-bind="opsFilter.dayTo" data-live="render"></label>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th class="num">#</th><th class="num">День</th><th>Тип</th><th>Магазин</th><th>Источник</th><th>Товары [остаток до→после]</th><th class="num">Сумма</th><th class="num">Касса до → после</th><th class="hide-sm">Комментарий</th></tr></thead>
        <tbody>${page.map((o) => `
          <tr class="clickable" data-action="ops-expand" data-id="${o.id}">
            <td class="num">${o.id}</td><td class="num">${o.day}</td><td>${typeBadge(o.type)}${o.category ? ` <small>${L().CATEGORY_LABELS[o.category]}</small>` : ''}</td>
            <td>${storeName(o.storeId)}</td><td class="${o.source === 'auto' ? 'src-auto' : ''}">${o.source === 'auto' ? '🤖 ' : ''}${L().SOURCE_LABELS[o.source]}</td>
            <td>${linesHtml(o)}</td><td class="num"><b>${o.amount ? signed(o.amount) : '0 ₽'}</b></td>
            <td class="num">${money(o.cashBefore)} → ${money(o.cashAfter)}</td><td class="hide-sm"><small>${esc(o.note)}</small></td>
          </tr>${UI.expandedOp === o.id ? opDetails(o) : ''}`).join('') || '<tr><td colspan="9" class="empty">Операций не найдено</td></tr>'}
        </tbody>
        <tfoot><tr><td colspan="6">Итого по выборке (${num(list.length)} опер.): продано ${num(t.unitsSold)} шт., поставлено ${num(t.unitsBought)} шт.</td>
          <td class="num">${signed(t.net)}</td><td class="num" colspan="2"><small>поступления ${money(inflow)} · выплаты ${money(outflow)}</small></td></tr></tfoot>
      </table></div>
      <div class="pager"><button class="btn sm" data-action="ops-page" data-p="0" ${UI.opsPage === 0 ? 'disabled' : ''}>«</button>
        <button class="btn sm" data-action="ops-page" data-p="${UI.opsPage - 1}" ${UI.opsPage === 0 ? 'disabled' : ''}>‹</button>
        <span>стр. ${UI.opsPage + 1} из ${pages}</span>
        <button class="btn sm" data-action="ops-page" data-p="${UI.opsPage + 1}" ${UI.opsPage >= pages - 1 ? 'disabled' : ''}>›</button>
        <button class="btn sm" data-action="ops-page" data-p="${pages - 1}" ${UI.opsPage >= pages - 1 ? 'disabled' : ''}>»</button></div>
      <p class="explain">Итог внизу пересчитывается из отфильтрованных записей. Без фильтров он равен деньгам бизнеса: ${signed(L().totals(s.ops).net)} = ${money(s.cash)}. Нажмите на строку, чтобы увидеть, как операция изменила остатки и деньги.</p>`;
  };

  function opDetails(o) {
    const rows = o.lines.map((l) => {
      const p = PRODUCT[l.sku];
      const sum = l.qty * l.unitPrice;
      return `<tr><td>${p.emoji} ${p.name}</td><td class="num">${l.qty}</td><td class="num">${l.unitPrice} ₽</td><td class="num">${money(sum)}</td>
        <td class="num">${l.unitCost != null ? l.unitCost + ' ₽' : '—'}</td><td class="num">${l.stockBefore} → <b>${l.stockAfter}</b></td></tr>`;
    }).join('');
    return `<tr class="details"><td colspan="9">
      <b>Операция #${o.id}</b> · день ${o.day} · ${L().TYPE_LABELS[o.type]} · ${storeName(o.storeId)} · ${L().SOURCE_LABELS[o.source]}${o.ruleId ? ` · правило #${o.ruleId}` : ''}<br>
      ${rows ? `<div class="table-wrap" style="margin:8px 0"><table><thead><tr><th>Товар</th><th class="num">Кол-во</th><th class="num">Цена</th><th class="num">Сумма</th><th class="num">Себест./шт</th><th class="num">Остаток</th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}
      ${o.type === 'purchase' ? `Товар ${money(o.goods)} + доставка ${money(o.fee)} = ${money(-o.amount)}<br>` : ''}
      Деньги бизнеса: ${money(o.cashBefore)} ${o.amount >= 0 ? '+' : '−'} ${money(Math.abs(o.amount))} = <b>${money(o.cashAfter)}</b>
      ${o.type === 'withdrawal' ? '<br>Эта сумма ушла в карман владельца и не считается расходом бизнеса.' : ''}
      <br><small>${esc(o.note)}</small></td></tr>`;
  }

  /* ================= ОТЧЁТЫ ================= */
  function reportRange() {
    const s = st(), r = UI.report;
    const last = Math.max(1, s.day - 1);
    if (r.preset === '1') return { from: last, to: last };
    if (r.preset === '7') return { from: Math.max(1, last - 6), to: last };
    if (r.preset === '30') return { from: Math.max(1, last - 29), to: last };
    if (r.preset === 'all') return { from: 1, to: s.day };
    return { from: Number(r.from) || 1, to: Number(r.to) || s.day };
  }

  V.reports = function () {
    const s = st();
    const range = reportRange();
    const storeId = UI.report.storeId;
    const rep = L().periodReport(s, Object.assign({ storeId }, range));
    const rec = L().reconcile(s);
    const presets = [['1', 'Вчера'], ['7', '7 дней'], ['30', '30 дней'], ['all', 'Всё время'], ['custom', 'Свой']];
    const series = dailySeries(range, storeId);

    return `
      <div class="row" style="margin-bottom:12px"><h2>📊 Отчёты и сверка</h2><span class="spacer"></span>
        ${presets.map(([v, l]) => `<button class="chip ${UI.report.preset === v ? 'active' : ''}" data-action="report-preset" data-v="${v}">${l}</button>`).join('')}
        ${UI.report.preset === 'custom' ? `<input type="number" style="width:80px" value="${range.from}" data-bind="report.from" data-live="render"> – <input type="number" style="width:80px" value="${range.to}" data-bind="report.to" data-live="render">` : ''}
      </div>
      ${storeChips(true, storeId, 'report-store')}
      <div class="grid-2">
        <div class="card"><h3>Результат за дни ${range.from}–${range.to}${storeId !== 'all' ? ' · ' + storeName(storeId) : ''}</h3>
          <table class="pnl">
            <tr><td>Выручка от продаж (${num(rep.sales)} чеков, ${num(rep.unitsSold)} шт.)</td><td class="num pos">${money(rep.revenue)}</td></tr>
            <tr><td>− Себестоимость проданного</td><td class="num">${money(-rep.cogs)}</td></tr>
            <tr class="sub"><td>= Валовая прибыль</td><td class="num">${money(rep.gross)}</td></tr>
            <tr><td>− Аренда</td><td class="num">${money(-rep.rent)}</td></tr>
            <tr><td>− Зарплата</td><td class="num">${money(-rep.salary)}</td></tr>
            <tr><td>− Доставка (${rep.purchases} поставок)</td><td class="num">${money(-rep.deliveryFees)}</td></tr>
            <tr class="total"><td>= Результат периода</td><td class="num ${rep.operatingResult < 0 ? 'neg' : 'pos'}">${money(rep.operatingResult)}</td></tr>
          </table>
          <p class="explain">Закупка товара — не расход: деньги превращаются в запас и становятся себестоимостью, когда товар продан (по средней цене закупки).
          Инвестиции и деньги владельца в результат <b>не входят</b>.</p>
        </div>
        <div class="card"><h3>Движение денег бизнеса</h3>
          <table class="pnl">
            ${storeId === 'all' ? `<tr><td>Деньги на начало периода</td><td class="num">${money(rep.cashStart)}</td></tr>` : ''}
            ${rep.capital ? `<tr><td>+ Стартовый капитал</td><td class="num pos">${money(rep.capital)}</td></tr>` : ''}
            <tr><td>+ Выручка</td><td class="num pos">${money(rep.revenue)}</td></tr>
            <tr><td>− Закупки товара</td><td class="num">${money(-rep.purchasesGoods)}</td></tr>
            <tr><td>− Доставка</td><td class="num">${money(-rep.deliveryFees)}</td></tr>
            <tr><td>− Аренда и зарплата</td><td class="num">${money(-(rep.rent + rep.salary))}</td></tr>
            <tr><td>− Инвестиции (развитие)</td><td class="num">${money(-rep.investments)}</td></tr>
            <tr><td>− Забрал владелец 👛</td><td class="num">${money(-rep.withdrawals)}</td></tr>
            <tr class="total"><td>= Изменение денег</td><td class="num">${signed(rep.net)}</td></tr>
            ${storeId === 'all' ? `<tr><td>Деньги на конец периода</td><td class="num"><b>${money(rep.cashEnd)}</b></td></tr>
            <tr class="sub"><td>Проверка: начало + изменение = конец</td><td class="num">${rep.cashStart + rep.net === rep.cashEnd ? '✅' : '❌'}</td></tr>` : ''}
          </table>
          <p class="explain">Карман владельца (всего ${money(s.ownerPocket)}) хранится отдельно и не смешивается с деньгами бизнеса.</p>
        </div>
      </div>
      <div class="card" style="margin-top:16px"><h3>По дням</h3>${chart(series)}
        <div class="legend"><span><i style="background:#f4b892"></i>выручка</span><span><i style="background:#2e8b57"></i>результат дня</span><span><i style="background:#c8412c"></i>убыток</span></div></div>
      ${s.stores.length > 1 ? storesTable(range) : ''}
      <div class="card ${rec.ok ? 'ok' : 'bad'}" style="margin-top:16px">
        <h3>${rec.ok ? '✅' : '❌'} Сверка итогов с записями <span class="spacer"></span><button class="btn sm" data-action="reconcile">Пересчитать</button></h3>
        <p class="explain">Все деньги и остатки заново пересчитываются из ${num(s.ops.length)} операций журнала и сравниваются с текущим состоянием игры.</p>
        ${rec.checks.map((c) => `<div class="check"><span>${c.ok ? '✅' : '❌'}</span><span>${c.name}${c.detail ? `<br><small>${esc(c.detail)}</small>` : ''}</span>
          <span class="num mono">${c.money ? `${money(c.actual)} / ${money(c.expected)}` : ''}</span></div>`).join('')}
      </div>`;
  };

  function dailySeries(range, storeId) {
    const days = {};
    for (let d = range.from; d <= Math.min(range.to, st().day - 1); d++) days[d] = { day: d, revenue: 0, result: 0 };
    for (const o of st().ops) {
      const r = days[o.day];
      if (!r || (storeId !== 'all' && o.storeId !== storeId)) continue;
      if (o.type === 'sale') { r.revenue += o.amount; r.result += o.amount - o.lines.reduce((a, l) => a + l.qty * l.unitCost, 0); }
      else if (o.type === 'expense') r.result += o.amount;
      else if (o.type === 'purchase') r.result -= o.fee;
    }
    return Object.values(days);
  }

  function chart(series) {
    if (!series.length) return '<div class="empty">Нет завершённых дней в периоде</div>';
    const W = 600, H = 180, pad = 4;
    const max = Math.max(1, ...series.map((d) => Math.max(d.revenue, d.result)));
    const min = Math.min(0, ...series.map((d) => d.result));
    const y = (v) => H - pad - ((v - min) / (max - min)) * (H - 2 * pad);
    const bw = (W - 2 * pad) / series.length;
    const bars = series.map((d, i) => {
      const x = pad + i * bw;
      const rTop = y(Math.max(0, d.result)), rBot = y(Math.min(0, d.result));
      return `<g><title>День ${d.day}: выручка ${money(d.revenue)}, результат ${money(d.result)}</title>
        <rect x="${x + bw * 0.1}" y="${y(d.revenue)}" width="${bw * 0.8}" height="${Math.max(0, y(0) - y(d.revenue))}" fill="#f4b892" rx="2"></rect>
        <rect x="${x + bw * 0.3}" y="${rTop}" width="${bw * 0.4}" height="${Math.max(1, rBot - rTop)}" fill="${d.result < 0 ? '#c8412c' : '#2e8b57'}" rx="1"></rect></g>`;
    }).join('');
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="#ccc" stroke-width="1"></line>${bars}</svg>
      <div class="row muted" style="font-size:12px"><span>день ${series[0].day}</span><span class="spacer"></span><span>макс. выручка ${money(max)}</span><span class="spacer"></span><span>день ${series[series.length - 1].day}</span></div>`;
  }

  function storesTable(range) {
    const rows = L().storesReport(st(), range);
    return `<div class="card" style="margin-top:16px"><h3>🏙️ Сравнение точек сети</h3><div class="table-wrap"><table>
      <thead><tr><th>Точка</th><th class="num">Открыта</th><th class="num">Выручка</th><th class="num">Себестоимость</th><th class="num">Опер. расходы</th><th class="num">Результат</th><th class="num">Маржа</th></tr></thead>
      <tbody>${rows.map((r) => `<tr><td>🏪 ${esc(r.store.name)}</td><td class="num">день ${r.store.openedDay}</td><td class="num">${money(r.revenue)}</td><td class="num">${money(r.cogs)}</td>
        <td class="num">${money(r.opex)}</td><td class="num ${r.operatingResult < 0 ? 'neg' : 'pos'}">${money(r.operatingResult)}</td><td class="num">${Math.round(r.margin * 100)}%</td></tr>`).join('')}</tbody></table></div></div>`;
  }

  /* ================= АВТОМАТИЗАЦИЯ ================= */
  V.automation = function () {
    const s = st(), f = UI.forms.rule, stage = Shop.stageOf(s);
    const autoOps = s.ops.filter((o) => o.source === 'auto').slice(-80).reverse();
    const opt = (pairs, cur) => pairs.map(([v, l]) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${l}</option>`).join('');
    const exampleStore = s.stores[0].id;
    return `
      <div class="grid-2">
        <div class="card"><h3>➕ Новое правило <span class="spacer"></span><small>${s.rules.length} / ${stage.maxRules} на этапе «${stage.name}»</small></h3>
          <div class="form-row">
            <label class="field">Магазин<select data-bind="rule.storeId">${opt([['all', 'Все точки']].concat(s.stores.map((x) => [x.id, x.name])), f.storeId)}</select></label>
            <label class="field">Товар<select data-bind="rule.sku">${opt([['all', 'Любой товар']].concat(Shop.unlockedProducts(s).map((p) => [p.sku, p.emoji + ' ' + p.name])), f.sku)}</select></label>
            <label class="field">Режим<select data-bind="rule.mode">${opt([['adaptive', '🧠 Адаптивный (по прогнозу)'], ['fixed', '📏 Фиксированный порог']], f.mode)}</select></label>
          </div>
          <div class="form-row" style="margin-top:8px">
            ${f.mode === 'fixed'
              ? `<label class="field">Если остаток ≤<input type="number" min="0" value="${f.threshold}" data-bind="rule.threshold"></label>
                 <label class="field">заказать, шт.<input type="number" min="1" value="${f.qty}" data-bind="rule.qty"></label>`
              : `<label class="field">Запас на дней<input type="number" min="1" max="14" value="${f.coverDays}" data-bind="rule.coverDays"></label>`}
            <button class="btn primary" data-action="add-rule" ${s.rules.length >= stage.maxRules ? 'disabled' : ''}>Создать</button>
          </div>
          <p class="explain" style="margin-top:10px">${f.mode === 'fixed'
            ? 'Каждый вечер: если остаток товара ≤ порога — заказать указанное количество (не больше свободного места на складе).'
            : `Порог = ⌈прогноз × ${s.adaptation.params.safety}⌉, заказ до уровня ⌈прогноз × дней⌉. Прогноз учится на продажах и упущенном спросе, поэтому правило само подстраивается под рынок и события.`}
            Если денег не хватает, автозаказ урезается до доступной суммы; если не хватает даже на 1 шт. — в журнал пишется операция «Отказ».</p>
        </div>
        <div class="card"><h3>📋 Правила</h3>
          ${s.rules.length ? s.rules.map((r) => {
            const lv = r.mode === 'adaptive' && r.sku !== 'all' ? Shop.Automation.levels(s, r, r.storeId === 'all' ? exampleStore : r.storeId, r.sku) : null;
            return `<div class="feed-item" style="grid-template-columns:auto 1fr auto">
              <span>${r.enabled ? '🟢' : '⚪'}</span>
              <span><b>#${r.id}</b> ${esc(Shop.Automation.describe(s, r))}<br>
              <small>сработало ${r.triggers} раз${r.lastDay ? `, последний — день ${r.lastDay}` : ''}${lv ? ` · сейчас: ${lv.basis}` : ''}</small></span>
              <span class="row" style="flex-wrap:nowrap"><button class="btn sm" data-action="rule-ops" data-id="${r.id}" title="Показать заказы правила в журнале">🧾</button>
              <button class="btn sm" data-action="toggle-rule" data-id="${r.id}">${r.enabled ? 'Выкл' : 'Вкл'}</button>
              <button class="btn sm danger" data-action="del-rule" data-id="${r.id}">✕</button></span></div>`;
          }).join('') : '<div class="empty">Правил пока нет. Создайте первое — например «Любой товар, адаптивно, запас на 3 дня».</div>'}
          ${adaptiveLevelsTable()}
        </div>
      </div>
      <div class="card" style="margin-top:16px"><h3>🤖 Когда автоматизация сработала и что изменила</h3>
        ${autoOps.length ? `<div class="table-wrap" style="max-height:480px;overflow:auto"><table>
          <thead><tr><th class="num">#</th><th class="num">День</th><th>Магазин</th><th>Результат</th><th>Товары [остаток до→после]</th><th class="num">Сумма</th><th class="num">Касса после</th><th>Почему</th></tr></thead>
          <tbody>${autoOps.map((o) => `<tr><td class="num">${o.id}</td><td class="num">${o.day}</td><td>${storeName(o.storeId)}</td><td>${typeBadge(o.type)}</td>
            <td>${linesHtml(o)}</td><td class="num">${signed(o.amount)}</td><td class="num">${money(o.cashAfter)}</td><td><small>${esc(o.note)}</small></td></tr>`).join('')}</tbody></table></div>`
          : '<div class="empty">Автоматизация ещё не срабатывала. Правила проверяются вечером при «▶ Провести день».</div>'}
      </div>`;
  };

  function adaptiveLevelsTable() {
    const s = st();
    const adaptive = s.rules.find((r) => r.enabled && r.mode === 'adaptive');
    if (!adaptive) return '';
    const store = curStore();
    const skus = adaptive.sku === 'all' ? Shop.unlockedProducts(s).map((p) => p.sku) : [adaptive.sku];
    return `<details style="margin-top:10px" open><summary>Текущие пороги правила #${adaptive.id} для «${esc(store.name)}»</summary>
      <div class="table-wrap" style="margin-top:6px"><table><thead><tr><th>Товар</th><th class="num">Прогноз</th><th class="num">Порог</th><th class="num">Цель</th><th class="num">Остаток</th></tr></thead><tbody>
      ${skus.map((sku) => { const lv = Shop.Automation.levels(s, adaptive, store.id, sku); return `<tr><td>${PRODUCT[sku].emoji} ${PRODUCT[sku].name}</td><td class="num">${lv.forecast.toFixed(1)}</td><td class="num">${lv.threshold}</td><td class="num">${lv.target}</td><td class="num ${store.stock[sku] <= lv.threshold ? 'neg' : ''}">${store.stock[sku]}</td></tr>`; }).join('')}
      </tbody></table></div><p class="explain">Пороги меняются вместе с прогнозом — это и есть влияние накопленных данных на поведение.</p></details>`;
  }

  /* ================= АДАПТАЦИЯ ================= */
  V.adaptation = function () {
    const s = st(), ad = s.adaptation, store = curStore();
    const D = Shop.ADAPT_DEFAULTS;
    const log = ad.log.filter((x) => x.storeId === store.id && (UI.adapt.sku === 'all' || x.sku === UI.adapt.sku));
    const recent = log.slice(-80).reverse();
    return `
      ${storeChips()}
      <div class="grid-2">
        <div class="card"><h3>🧠 Как система учится</h3>
          <p class="explain"><b>Сигнал:</b> спрос за день по каждому товару в каждой точке = продано + упущено (товара не было).
          Отказы из-за высокой цены спросом не считаются.<br>
          <b>Правило:</b> прогноз ← прогноз + α × (спрос − прогноз) — экспоненциальное сглаживание после каждого дня.<br>
          <b>Начальные значения:</b> прогноз ${D.priorForecast} шт./день для всех товаров, α = ${D.alpha}, страховой коэффициент ${D.safety}.<br>
          <b>На что влияет:</b> пороги и объёмы адаптивных правил автозаказа, рекомендации «🧠 по прогнозу» в поставке и столбец «Хватит на».<br>
          <b>Не влияет:</b> на уже проведённые операции — они неизменны.<br>
          <b>Хранение:</b> в сохранении игры (IndexedDB браузера), раздел <span class="kbd">adaptation</span>. Обучено дней: ${ad.log.length ? new Set(ad.log.map((x) => x.day)).size : 0}${ad.resetCount ? `, сбросов: ${ad.resetCount} (последний — день ${ad.resetDay})` : ''}.</p>
        </div>
        <div class="card"><h3>⚙️ Параметры</h3>
          <div class="form-row">
            <label class="field">α — скорость обучения (0…1)<input type="number" step="0.05" min="0" max="1" id="ad-alpha" value="${ad.params.alpha}"></label>
            <label class="field">Страховой коэффициент (1…4)<input type="number" step="0.1" min="1" max="4" id="ad-safety" value="${ad.params.safety}"></label>
          </div>
          <div class="row" style="margin-top:10px"><button class="btn primary" data-action="save-adapt">Сохранить</button>
            <button class="btn danger" data-action="reset-adapt">↺ Сбросить адаптацию</button></div>
          <p class="explain" style="margin-top:8px">Большое α — быстро реагирует на события (жара, матч), но шумит. Малое — стабильно, но догоняет медленно.
          Сброс возвращает прогнозы к ${D.priorForecast} шт./день и параметры по умолчанию; операции, деньги и остатки не меняются.</p>
        </div>
      </div>
      <div class="card" style="margin-top:16px"><h3>📈 Прогнозы спроса — ${esc(store.name)}</h3>
        <div class="table-wrap"><table>
          <thead><tr><th>Товар</th><th class="num">Начальный</th><th class="num">Сейчас</th><th class="num">Изменение</th><th class="num">Наблюдений</th><th>Спрос (точки) и прогноз (линия), посл. 20 дн.</th><th class="num">Событие</th></tr></thead>
          <tbody>${Shop.unlockedProducts(s).map((p) => {
            const rec = ad.forecasts[store.id][p.sku];
            const hist = ad.log.filter((x) => x.storeId === store.id && x.sku === p.sku).slice(-20);
            const m = Shop.eventMult(s, p.sku);
            return `<tr><td>${p.emoji} ${p.name}</td><td class="num">${ad.params.priorForecast}</td><td class="num"><b>${rec.f.toFixed(1)}</b></td>
              <td class="num">${signedNum(rec.f - ad.params.priorForecast)}</td><td class="num">${rec.n}</td><td>${spark(hist)}</td>
              <td class="num">${m !== 1 ? `×${m}` : ''}</td></tr>`;
          }).join('')}</tbody></table></div></div>
      <div class="card" style="margin-top:16px"><h3>🗂️ Какие данные изменили прогноз <span class="spacer"></span>
        <select style="max-width:200px" data-bind="adapt.sku"><option value="all">Все товары</option>${productOptions(UI.adapt.sku)}</select></h3>
        ${recent.length ? `<div class="table-wrap" style="max-height:420px;overflow:auto"><table>
          <thead><tr><th class="num">День</th><th>Товар</th><th class="num">Продано</th><th class="num">Упущено</th><th class="num">Спрос</th><th class="num">Прогноз до → после</th></tr></thead>
          <tbody>${recent.map((x) => `<tr><td class="num">${x.day}</td><td>${PRODUCT[x.sku].emoji} ${PRODUCT[x.sku].name}</td><td class="num">${x.sold}</td>
            <td class="num ${x.lost ? 'neg' : ''}">${x.lost}</td><td class="num"><b>${x.observed}</b></td><td class="num">${x.before} → <b>${x.after}</b></td></tr>`).join('')}</tbody></table></div>`
          : '<div class="empty">Пока нет данных: прогноз обновляется после каждого проведённого дня.</div>'}
      </div>`;
  };

  const signedNum = (n) => `<span class="${n > 0.05 ? 'pos' : n < -0.05 ? 'neg' : 'muted'}">${n > 0 ? '+' : ''}${n.toFixed(1)}</span>`;

  function spark(hist) {
    if (hist.length < 2) return '<span class="muted">мало данных</span>';
    const W = 120, H = 28;
    const max = Math.max(1, ...hist.map((h) => Math.max(h.observed, h.after)));
    const x = (i) => (i / (hist.length - 1)) * (W - 4) + 2;
    const y = (v) => H - 2 - (v / max) * (H - 4);
    const line = hist.map((h, i) => `${x(i)},${y(h.after)}`).join(' ');
    const dots = hist.map((h, i) => `<circle cx="${x(i)}" cy="${y(h.observed)}" r="1.8" fill="${h.lost ? '#c8412c' : '#e2662f'}"></circle>`).join('');
    return `<svg class="spark" viewBox="0 0 ${W} ${H}"><polyline points="${line}" fill="none" stroke="#2f6fb5" stroke-width="1.5"></polyline>${dots}</svg>`;
  }

  /* ================= РАЗВИТИЕ ================= */
  V.growth = function () {
    const s = st();
    const chk = Shop.nextStageCheck(s);
    const cards = Shop.STAGES.map((stg) => {
      const cls = stg.id < s.stage ? 'done' : stg.id === s.stage ? 'current' : '';
      let body = '';
      if (chk && chk.next.id === stg.id) {
        body = `<p><b>Условия перехода:</b></p>${chk.conds.map((c) => `<div class="cond">${c.met ? '✅' : '⬜'} ${c.label}: ${c.money ? money(c.have) : c.have} / ${c.money ? money(c.need) : c.need}</div>
          <div class="progress ${c.met ? 'met' : ''}"><i style="width:${Math.max(0, Math.min(100, (c.have / c.need) * 100))}%"></i></div>`).join('')}
          <button class="btn primary" data-action="upgrade" ${chk.ready ? '' : 'disabled'} style="width:100%">${stg.id === 1 ? 'Переехать в магазин' : 'Открыть вторую точку'} за ${money(stg.cost)}</button>`;
      } else if (stg.id === s.stage) body = '<p class="pos"><b>Вы здесь</b></p>';
      else if (stg.id < s.stage) body = '<p class="muted">Пройдено ✔</p>';
      else body = '<p class="muted">Сначала пройдите предыдущий этап</p>';
      return `<div class="stage-card ${cls}"><div class="big">${stg.icon}</div><h3>${stg.name}</h3>
        <ul>${stg.perks.map((x) => `<li>${x}</li>`).join('')}</ul>
        <div class="explain">Покупателей в день ≈ ${stg.traffic} на точку · аренда ${money(stg.rent)}${stg.salary ? ` · зарплата ${money(stg.salary)}` : ''} · доставка ${money(stg.deliveryFee)}</div>
        ${body}</div>`;
    }).join('');
    const stage = Shop.stageOf(s);
    return `
      <h2 style="margin-bottom:12px">🚀 Развитие бизнеса</h2>
      <div class="stages">${cards}</div>
      <div class="card hint" style="margin-top:16px"><h3>Зачем расширяться?</h3>
        <p class="explain">Ларёк упирается в маленький поток покупателей и склад на 60 шт. Магазин даёт новые товары и в 2,5 раза больше покупателей,
        но аренда и зарплата выше — без запасов он быстро уйдёт в минус. Сеть умножает выручку на число точек, но каждую точку надо снабжать —
        тут без правил автоматизации не обойтись. Переход — инвестиция: деньги списываются из кассы и не входят в результат периода.</p></div>
      ${s.stage === 2 ? `<div class="card" style="margin-top:16px"><h3>🏙️ Точки сети (${s.stores.length} / ${stage.maxStores})</h3>
        ${s.stores.map((x) => `<div class="feed-item"><span>🏪</span><span><b>${esc(x.name)}</b><br><small>открыта в день ${x.openedDay} · на складе ${Object.values(x.stock).reduce((a, b) => a + b, 0)} шт.</small></span><span></span></div>`).join('')}
        ${s.stores.length < stage.maxStores ? `<div class="form-row" style="margin-top:10px"><label class="field">Название новой точки<input type="text" maxlength="40" placeholder="Магазин №${s.stores.length + 1}" value="${esc(UI.forms.openStore.name)}" data-bind="openStore.name"></label>
          <button class="btn primary" data-action="open-store" ${s.cash < stage.newStoreCost ? 'disabled' : ''}>Открыть за ${money(stage.newStoreCost)}</button></div>
          <p class="explain">Склад новой точки пуст. Правило «Все точки» начнёт снабжать её автоматически.</p>` : ''}</div>` : ''}`;
  };

  /* ================= ДЕЙСТВИЯ ================= */
  const A = (Shop.Actions = {});
  const s = () => UI.state;

  A.tab = (el) => { UI.tab = el.dataset.tab; UI.render(); window.scrollTo({ top: 0 }); };
  A.goto = A.tab;
  A.store = (el) => { UI.storeId = el.dataset.id; UI.render(); };
  A['goto-report'] = (el) => {
    UI.report.preset = 'custom'; UI.report.from = Number(el.dataset.from); UI.report.to = Number(el.dataset.to);
    UI.tab = 'reports'; UI.render();
  };

  A['run-day'] = () => UI.runDay();
  A['run-days'] = (el) => UI.runDays(Number(el.dataset.n));
  A['run-days-custom'] = () => {
    UI.modal(`<h2>⏩ Сгенерировать поток операций</h2><p>Сколько игровых дней провести подряд? Покупатели, расходы, адаптация и автоматизация работают как обычно.</p>
      <div class="form-row"><label class="field">Дней (1–365)<input type="number" id="nd" min="1" max="365" value="90"></label>
      <button class="btn primary" id="nd-go">Запустить</button></div>`, (m) => {
      m.querySelector('#nd-go').addEventListener('click', () => {
        const n = Math.round(Number(m.querySelector('#nd').value));
        if (!(n >= 1 && n <= 365)) return UI.toast('⛔ Введите от 1 до 365', 'err');
        m.remove(); UI.runDays(n);
      });
    });
  };

  A.buy = () => {
    const f = UI.forms.buy;
    UI.apply(Shop.purchase(s(), UI.storeId, [{ sku: f.sku, qty: Number(f.qty) }]), {
      after: (r) => { UI.truck(`+${r.op.lines[0].qty} ${PRODUCT[f.sku].emoji}`); UI.coins(r.op.amount); UI.popSlots([f.sku]); },
    });
  };
  A['buy-reco'] = (el) => { UI.forms.buy.qty = Number(el.dataset.qty); UI.render(); };
  A['quick-order'] = (el) => {
    UI.apply(Shop.purchase(s(), UI.storeId, [{ sku: el.dataset.sku, qty: Number(el.dataset.qty) }]));
  };
  A.sell = () => {
    const f = UI.forms.sell;
    UI.apply(Shop.sell(s(), UI.storeId, [{ sku: f.sku, qty: Number(f.qty) }]), {
      after: (r) => { UI.coins(r.op.amount); UI.popSlots([f.sku]); },
    });
  };
  A.withdraw = () => UI.apply(Shop.withdraw(s(), Number(UI.forms.withdraw.amount)));
  A['set-price'] = (el) => {
    const sku = el.dataset.sku;
    const price = Number(document.getElementById('price-' + sku).value);
    const all = document.getElementById('price-all');
    const ids = all && all.checked ? s().stores.map((x) => x.id) : [UI.storeId];
    UI.apply(Shop.setPrice(s(), ids, sku, price));
  };

  A['ops-page'] = (el) => { UI.opsPage = Number(el.dataset.p); UI.render(); };
  A['ops-expand'] = (el, e) => {
    if (e.target.closest('a,button,input')) return;
    const id = Number(el.dataset.id);
    UI.expandedOp = UI.expandedOp === id ? null : id; UI.render();
  };
  A['ops-reset'] = () => {
    UI.opsFilter = { q: '', type: 'all', storeId: 'all', source: 'all', sku: 'all', dayFrom: '', dayTo: '' };
    UI.opsPage = 0; UI.render();
  };
  A['rule-ops'] = (el) => {
    A['ops-reset']();
    UI.opsFilter.source = 'auto'; UI.opsFilter.q = `Правило #${el.dataset.id}:`;
    UI.tab = 'ops'; UI.render();
  };
  A['export-csv'] = () => {
    const list = Shop.Ledger.filterOps(s(), UI.opsFilter);
    const blob = new Blob(['﻿' + Shop.Ledger.toCSV(s(), list)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `operations-day${s().day}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    UI.toast(`⬇️ Выгружено ${list.length} операций`, 'ok');
  };

  A['report-preset'] = (el) => {
    const r = UI.report;
    if (el.dataset.v === 'custom') { const cur = reportRange(); r.from = cur.from; r.to = cur.to; }
    r.preset = el.dataset.v; UI.render();
  };
  A['report-store'] = (el) => { UI.report.storeId = el.dataset.id; UI.render(); };
  A.reconcile = () => { UI.render(); UI.toast(Shop.Ledger.reconcile(s()).ok ? '✅ Сверка пройдена' : '❌ Есть расхождения', Shop.Ledger.reconcile(s()).ok ? 'ok' : 'err'); };

  A['add-rule'] = () => {
    const f = UI.forms.rule;
    const rule = { storeId: f.storeId, sku: f.sku, mode: f.mode };
    if (f.mode === 'fixed') { rule.threshold = Number(f.threshold); rule.qty = Number(f.qty); }
    else rule.coverDays = Number(f.coverDays);
    UI.apply(Shop.Automation.add(s(), rule));
  };
  A['toggle-rule'] = (el) => UI.apply(Shop.Automation.toggle(s(), Number(el.dataset.id)));
  A['del-rule'] = (el) => UI.apply(Shop.Automation.remove(s(), Number(el.dataset.id)));

  A['save-adapt'] = () => UI.apply(Shop.Adaptation.setParams(s(), {
    alpha: document.getElementById('ad-alpha').value, safety: document.getElementById('ad-safety').value,
  }));
  A['reset-adapt'] = () => UI.confirm('Сбросить адаптацию?',
    'Прогнозы спроса вернутся к начальным 5 шт./день, параметры — к значениям по умолчанию, журнал обучения очистится. Проведённые операции, деньги и остатки не изменятся.',
    'Сбросить', () => UI.apply(Shop.Adaptation.reset(s())));

  A.upgrade = () => UI.apply(Shop.upgrade(s()), { after: () => { UI._announced = null; } });
  A['open-store'] = () => UI.apply(Shop.openStore(s(), (UI.forms.openStore.name || '').trim()), {
    after: (r) => { UI.forms.openStore.name = ''; UI.storeId = r.op.storeId; UI.render(); },
  });

  A['new-game'] = () => UI.confirm('Начать заново?', 'Текущий прогресс, журнал операций и параметры адаптации будут удалены.', 'Новая игра', async () => {
    await Shop.Storage.clear();
    UI.state = Shop.newGame(); UI.storeId = 'S1'; UI.tab = 'world'; UI.prevCash = UI.state.cash; UI.lastSummary = null;
    UI.persist(); UI.render(); UI.toast('🛖 Новая игра: у вас ларёк и 2 000 ₽. Закажите первую поставку!', 'ok');
  });
  A.demo = () => UI.confirm('Загрузить демо?', 'Будет создана игра, сыгранная автопилотом 24 дня: первая закупка, адаптивное правило, переходы между этапами. Текущий прогресс заменится.', 'Загрузить', () => {
    UI.state = UI.buildDemo(24); UI.storeId = 'S1'; UI.prevCash = UI.state.cash;
    UI.persist(); UI.render(); UI.toast('🎬 Демо загружено: 24 дня истории', 'ok');
  });
})();
