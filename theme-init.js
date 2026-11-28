// Применяет сохранённые настройки (цветовая гамма, размер текста, анимации)
// до отрисовки страницы, чтобы не было «мигания» цветов при загрузке.
(function () {
  try {
    var root = document.documentElement;

    var theme = localStorage.getItem('theme');
    if (theme === 'night' || theme === 'pink' || theme === 'blue') {
      root.setAttribute('data-theme', theme);
    }

    var scale = localStorage.getItem('textScale');
    if (scale === '0.9' || scale === '1.15') {
      root.style.setProperty('--text-scale', scale);
    }

    if (localStorage.getItem('motion') === 'off') {
      root.setAttribute('data-motion', 'off');
    }
  } catch (e) {
    // localStorage недоступен — остаются настройки по умолчанию
  }
})();
