(() => {
  const el = document.querySelector('.hero-statement');
  const text = el?.querySelector('.hero-statement-text');
  if (!el || !text) return;

  const range = document.createRange();
  range.selectNodeContents(text);

  function fitHeroStatement() {
    const style = getComputedStyle(el);
    const availableHeight = el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    const rootSize = parseFloat(getComputedStyle(document.documentElement).fontSize);
    let minSize = 1;
    let maxSize = 400;

    while (maxSize - minSize > 0.25) {
      const size = (minSize + maxSize) / 2;
      el.style.setProperty('--hero-font-size', `${size / rootSize}rem`);
      const bounds = range.getBoundingClientRect();
      if (text.scrollWidth <= text.clientWidth &&
        text.getBoundingClientRect().height <= availableHeight - 4 && bounds.height <= availableHeight - 4) {
        minSize = size;
      } else {
        maxSize = size;
      }
    }

    el.style.setProperty('--hero-font-size', `${minSize / rootSize}rem`);
  }

  fitHeroStatement();
  document.fonts.ready.then(fitHeroStatement);
  new ResizeObserver(fitHeroStatement).observe(el);
})();