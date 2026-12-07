/* Детерминированный генератор случайных чисел (mulberry32).
 * Его состояние хранится в сохранении игры, поэтому симуляция воспроизводима. */
(function () {
  const Shop = (window.Shop = window.Shop || {});

  Shop.makeRng = function (state) {
    // state — объект { s: number }, мутируется
    function next() {
      state.s = (state.s + 0x6d2b79f5) | 0;
      let t = state.s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    return {
      next,
      int(min, max) { return min + Math.floor(next() * (max - min + 1)); },
      pickWeighted(items, weightFn) {
        let total = 0;
        for (const it of items) total += weightFn(it);
        if (total <= 0) return null;
        let r = next() * total;
        for (const it of items) {
          r -= weightFn(it);
          if (r <= 0) return it;
        }
        return items[items.length - 1];
      },
    };
  };
})();
