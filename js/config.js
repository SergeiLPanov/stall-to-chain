/* Игровые константы: товары, этапы развития, события рынка, параметры по умолчанию.
 * Все суммы — целые рубли, чтобы итоги сходились без ошибок округления. */
(function () {
  const Shop = (window.Shop = window.Shop || {});

  // stage — с какого этапа товар доступен. pop — относительная популярность у покупателей.
  Shop.PRODUCTS = [
    { sku: 'water',   name: 'Вода',     emoji: '💧', cost: 18,  refPrice: 40,  pop: 1.0, stage: 0 },
    { sku: 'chips',   name: 'Чипсы',    emoji: '🥔', cost: 40,  refPrice: 75,  pop: 0.7, stage: 0 },
    { sku: 'choco',   name: 'Шоколад',  emoji: '🍫', cost: 45,  refPrice: 85,  pop: 0.6, stage: 0 },
    { sku: 'gum',     name: 'Жвачка',   emoji: '🍬', cost: 12,  refPrice: 30,  pop: 0.5, stage: 0 },
    { sku: 'bread',   name: 'Хлеб',     emoji: '🍞', cost: 25,  refPrice: 45,  pop: 0.9, stage: 1 },
    { sku: 'milk',    name: 'Молоко',   emoji: '🥛', cost: 50,  refPrice: 85,  pop: 0.8, stage: 1 },
    { sku: 'coffee',  name: 'Кофе',     emoji: '☕', cost: 180, refPrice: 320, pop: 0.3, stage: 1 },
    { sku: 'juice',   name: 'Сок',      emoji: '🧃', cost: 60,  refPrice: 110, pop: 0.5, stage: 1 },
    { sku: 'cookies', name: 'Печенье',  emoji: '🍪', cost: 55,  refPrice: 95,  pop: 0.5, stage: 1 },
    { sku: 'apples',  name: 'Яблоки',   emoji: '🍎', cost: 70,  refPrice: 130, pop: 0.6, stage: 1 },
  ];
  Shop.PRODUCT = Object.fromEntries(Shop.PRODUCTS.map((p) => [p.sku, p]));

  /* Этапы. requires — условия перехода НА этот этап, cost — инвестиция при переходе.
   * Параметры (traffic, capacity, rent...) действуют для каждой точки на этом этапе. */
  Shop.STAGES = [
    {
      id: 0, name: 'Ларёк', icon: '🛖',
      traffic: 28, capacity: 60, rent: 150, salary: 0, deliveryFee: 30,
      maxStores: 1, maxRules: 1,
      perks: ['4 товара', 'До 60 шт. каждого товара', '1 правило автоматизации'],
    },
    {
      id: 1, name: 'Магазин', icon: '🏪',
      traffic: 70, capacity: 200, rent: 400, salary: 300, deliveryFee: 50,
      maxStores: 1, maxRules: 4,
      cost: 5000,
      requires: { totalRevenue: 8000, cash: 5000 },
      perks: ['+6 новых товаров', 'Поток покупателей ×2.5', 'Склад до 200 шт.', 'До 4 правил автоматизации'],
    },
    {
      id: 2, name: 'Торговая сеть', icon: '🏙️',
      traffic: 70, capacity: 200, rent: 400, salary: 300, deliveryFee: 50,
      maxStores: 4, maxRules: 10,
      cost: 20000,
      requires: { totalRevenue: 60000, cash: 20000, profit7: 1 },
      newStoreCost: 15000,
      perks: ['Открытие до 4 точек', 'Правила для всей сети', 'До 10 правил автоматизации', 'Сравнение магазинов'],
    },
  ];

  // События рынка временно меняют спрос — на них видно, как адаптация догоняет реальность.
  Shop.EVENTS = [
    { id: 'heat',    title: 'Жара ☀️',              text: 'Вода раскупается вдвое активнее', mult: { water: 2.0, juice: 1.5 }, days: 5 },
    { id: 'match',   title: 'Футбольный матч ⚽',    text: 'Все берут чипсы',                  mult: { chips: 1.9 }, days: 3 },
    { id: 'valent',  title: 'Праздник 💝',           text: 'Шоколад в топе',                   mult: { choco: 2.0, cookies: 1.4 }, days: 3 },
    { id: 'cold',    title: 'Похолодание 🌧️',       text: 'Кофе нужнее, вода — меньше',       mult: { coffee: 1.8, water: 0.6 }, days: 5 },
    { id: 'apples',  title: 'Сезон яблок 🍎',        text: 'Свежий урожай',                    mult: { apples: 1.8 }, days: 6 },
    { id: 'diet',    title: 'Мода на ЗОЖ 🥗',        text: 'Меньше сладкого',                  mult: { choco: 0.5, chips: 0.6, gum: 0.7 }, days: 6 },
  ];

  Shop.START_CASH = 2000;
  Shop.EVENT_CHANCE = 0.12; // шанс нового события в день, если активных нет

  // Модель спроса покупателя
  Shop.DEMAND = {
    priceElasticity: 2.0, // при цене выше рыночной покупатель отказывается с вероятностью 1-(ref/price)^e
    extraItemChance: [0.35, 0.1], // шанс захотеть 2-й и 3-й товар
    doubleQtyChance: 0.2,
  };

  // Начальные параметры адаптации (их же восстанавливает «Сброс»)
  Shop.ADAPT_DEFAULTS = {
    alpha: 0.3,          // скорость обучения EMA: 0 — не учиться, 1 — помнить только вчера
    priorForecast: 5,    // априорный прогноз спроса, шт./день — «мы ничего не знаем»
    safety: 1.5,         // страховой коэффициент для адаптивных правил
  };

  Shop.SAVE_KEY = 'stall-to-chain-v1';
})();
