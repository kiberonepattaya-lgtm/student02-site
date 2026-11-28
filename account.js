// Страница «Личный кабинет»: вход, регистрация, корзина и история покупок.
// Использует функции аккаунтов из script.js (registerUser, loginUser, syncAuth и др.).
(function () {
  const root = document.getElementById('account-root');
  const PAYMENTS = { card: 'банковской картой', cash: 'наличными при получении', transfer: 'банковский перевод' };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // Объединяет корзину с сервера и товары, набранные до входа
  function mergeCarts(server, local) {
    const merged = server.map(item => ({ ...item }));
    local.forEach(item => {
      const found = merged.find(m => m.id && m.id === item.id);
      if (found) found.qty = Math.min(found.qty + item.qty, MAX_QTY);
      else merged.push(item);
    });
    return merged;
  }

  // ----- вход и регистрация -----
  function renderAuth(mode = 'login', message = '') {
    root.textContent = '';
    root.classList.remove('is-admin');
    const card = el('section', 'account-card');

    const tabs = el('div', 'auth-tabs');
    [['login', 'Вход'], ['register', 'Регистрация']].forEach(([id, label]) => {
      const tab = el('button', 'auth-tab' + (id === mode ? ' is-active' : ''), label);
      tab.type = 'button';
      tab.addEventListener('click', () => renderAuth(id));
      tabs.append(tab);
    });

    const form = el('form', 'auth-form');
    const loginInput = el('input');
    loginInput.name = 'login';
    loginInput.required = true;
    loginInput.autocomplete = 'username';
    loginInput.minLength = 3;
    loginInput.maxLength = 32;
    const passInput = el('input');
    passInput.name = 'password';
    passInput.type = 'password';
    passInput.required = true;
    passInput.minLength = 6;
    passInput.autocomplete = mode === 'login' ? 'current-password' : 'new-password';

    const loginLabel = el('label');
    loginLabel.append(el('span', '', 'Логин'), loginInput);
    const passLabel = el('label');
    passLabel.append(el('span', '', 'Пароль'), passInput);

    const hint = el('p', 'auth-hint', mode === 'register'
      ? 'Логин: латинские буквы, цифры, «.», «_», «-» (от 3 символов). Пароль — от 6 символов.'
      : 'Нет аккаунта? Откройте вкладку «Регистрация».');
    const error = el('p', 'auth-error', message);
    error.setAttribute('role', 'alert');
    error.hidden = !message;
    const submit = el('button', '', mode === 'login' ? 'Войти' : 'Зарегистрироваться');
    submit.type = 'submit';

    form.append(loginLabel, passLabel, hint, error, submit);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      submit.disabled = true;
      const guestCart = getCart(); // товары, набранные до входа
      const res = mode === 'login'
        ? await loginUser(loginInput.value, passInput.value)
        : await registerUser(loginInput.value, passInput.value);
      submit.disabled = false;

      if (res.error) {
        error.textContent = res.error;
        error.hidden = false;
        return;
      }

      const user = syncAuth();
      saveCart(mergeCarts(user.cart, guestCart)); // гостевая корзина + корзина аккаунта
      updateAccountLink();
      updateCartBadge();
      showAccount(user);
    });

    card.append(tabs, form);
    root.append(card);
    loginInput.focus();
  }

  // Выгрузка данных аккаунта в текстовый файл (без пароля)
  function downloadData() {
    const user = loadUsers()[currentUser];
    if (!user) return;
    const lines = ['Логин: ' + user.login, 'Создан: ' + user.created, '', 'В корзине сейчас:'];
    if (!user.cart.length) lines.push('  (пусто)');
    user.cart.forEach(i => lines.push('  ' + i.name + ' × ' + i.qty + ' — ' + formatPrice(itemPrice(i) * i.qty)));
    lines.push('', 'История покупок:');
    if (!user.orders.length) lines.push('  (пока нет)');
    user.orders.forEach(o => {
      lines.push('  Заказ №' + o.id + ' от ' + o.date + ' — итого ' + formatPrice(o.total));
      o.items.forEach(i => lines.push('    ' + i.name + ' × ' + i.qty));
      lines.push('    Оплата: ' + (PAYMENTS[o.payment] || o.payment) + '; ' + o.fullname + '; ' + o.address);
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/plain;charset=utf-8' }));
    link.download = user.login + '.txt';
    link.click();
    URL.revokeObjectURL(link.href);
  }

  // ----- кабинет администратора -----
  let adminPeriod = 30;

  function showAccount(user) {
    if (isAdmin()) renderAdmin();
    else renderProfile(user.orders);
  }

  function money(n) {
    return Math.round(n).toLocaleString('ru-RU') + ' к.руб.';
  }

  function dayKey(date) {
    const pad = n => String(n).padStart(2, '0');
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  function stockStatus(product, qty) {
    const low = product.cat === 'pets' ? 2 : 10;
    if (qty <= 0) return { text: 'Нет в наличии', cls: 'out' };
    if (qty <= low) return { text: 'Мало', cls: 'low' };
    return { text: 'В наличии', cls: 'ok' };
  }

  function rankRow(name, detail, share) {
    const row = el('div', 'rank-row');
    const top = el('div', 'rank-top');
    top.append(el('span', '', name), el('span', '', detail));
    const bar = el('div', 'rank-bar');
    const fill = el('i');
    fill.style.width = Math.max(share * 100, 2) + '%';
    bar.append(fill);
    row.append(top, bar);
    return row;
  }

  function renderAdmin() {
    root.textContent = '';
    root.classList.add('is-admin');

    const data = loadShopData();
    const byId = {};
    PRODUCTS.forEach(p => { byId[p.id] = p; });
    const since = Date.now() - adminPeriod * 86400000;
    const sales = data.sales.filter(s => new Date(s.date).getTime() >= since);

    // --- шапка кабинета ---
    const head = el('section', 'account-card account-head');
    const title = el('div');
    title.append(el('h2', '', 'Панель администратора'), el('p', 'order-meta', 'Вы вошли как ' + currentUser + '. Остатки и статистика продаж.'));
    const buttons = el('div', 'account-buttons');
    const reset = el('button', 'btn-outline', 'Сбросить тестовые данные');
    reset.type = 'button';
    reset.addEventListener('click', () => {
      if (confirm('Сбросить остатки и статистику к пробным данным? Реальные продажи будут удалены.')) {
        seedShopData();
        renderAdmin();
      }
    });
    const logout = el('button', '', 'Выйти');
    logout.type = 'button';
    logout.addEventListener('click', () => {
      logoutUser();
      updateAccountLink();
      updateCartBadge();
      renderAuth();
    });
    buttons.append(reset, logout);
    head.append(title, buttons);

    // --- период ---
    const tabs = el('div', 'auth-tabs period-tabs');
    [[7, '7 дней'], [30, '30 дней'], [90, '90 дней']].forEach(([days, label]) => {
      const tab = el('button', 'auth-tab' + (days === adminPeriod ? ' is-active' : ''), label);
      tab.type = 'button';
      tab.addEventListener('click', () => {
        adminPeriod = days;
        renderAdmin();
      });
      tabs.append(tab);
    });

    // --- показатели ---
    const revenue = sales.reduce((sum, s) => sum + s.price * s.qty, 0);
    const units = sales.reduce((sum, s) => sum + s.qty, 0);
    const lowCount = PRODUCTS.filter(p => stockStatus(p, data.stock[p.id] || 0).cls !== 'ok').length;
    const kpis = el('div', 'kpi-grid');
    [
      ['Выручка', money(revenue), ''],
      ['Продаж', String(sales.length), ''],
      ['Продано штук', String(units), ''],
      ['Средняя сумма продажи', sales.length ? money(revenue / sales.length) : '—', ''],
      ['Мало или нет в наличии', String(lowCount), lowCount ? ' is-warn' : ''],
    ].forEach(([label, value, mod]) => {
      const card = el('div', 'kpi' + mod);
      card.append(el('span', '', label), el('b', '', value));
      kpis.append(card);
    });

    // --- график выручки по дням ---
    const chartCard = el('section', 'account-card');
    chartCard.append(el('h2', '', 'Выручка по дням'));
    const perDay = {};
    sales.forEach(s => {
      const key = dayKey(new Date(s.date));
      perDay[key] = (perDay[key] || 0) + s.price * s.qty;
    });
    const days = [];
    for (let i = adminPeriod - 1; i >= 0; i--) {
      const day = new Date();
      day.setDate(day.getDate() - i);
      days.push(day);
    }
    const maxDay = Math.max(1, ...days.map(d => perDay[dayKey(d)] || 0));
    const chart = el('div', 'chart');
    days.forEach(day => {
      const value = perDay[dayKey(day)] || 0;
      const bar = el('div', 'bar');
      bar.style.height = Math.max((value / maxDay) * 100, 1) + '%';
      bar.title = day.toLocaleDateString('ru-RU') + ': ' + money(value);
      chart.append(bar);
    });
    const axis = el('div', 'chart-axis');
    axis.append(el('span', '', days[0].toLocaleDateString('ru-RU')), el('span', '', 'Максимум за день: ' + money(maxDay)), el('span', '', days[days.length - 1].toLocaleDateString('ru-RU')));
    chartCard.append(chart, axis);

    // --- топ товаров и категории ---
    const totals = {};
    sales.forEach(s => {
      const t = totals[s.id] || (totals[s.id] = { qty: 0, sum: 0 });
      t.qty += s.qty;
      t.sum += s.price * s.qty;
    });
    const top = Object.entries(totals).sort((x, y) => y[1].sum - x[1].sum).slice(0, 5);

    const topCard = el('section', 'account-card');
    topCard.append(el('h2', '', 'Топ товаров по выручке'));
    if (!top.length) topCard.append(el('p', '', 'Продаж за период нет.'));
    top.forEach(([id, t]) => {
      const name = byId[id] ? byId[id].name : id;
      topCard.append(rankRow(name, t.qty + ' шт. · ' + money(t.sum), t.sum / top[0][1].sum));
    });

    const catCard = el('section', 'account-card');
    catCard.append(el('h2', '', 'Продажи по разделам'));
    const cats = { pets: { name: 'Морские свинки', qty: 0, sum: 0 }, goods: { name: 'Корма и уход', qty: 0, sum: 0 } };
    sales.forEach(s => {
      const cat = byId[s.id] && cats[byId[s.id].cat];
      if (cat) {
        cat.qty += s.qty;
        cat.sum += s.price * s.qty;
      }
    });
    Object.values(cats).forEach(c => {
      catCard.append(rankRow(c.name, c.qty + ' шт. · ' + money(c.sum), revenue ? c.sum / revenue : 0));
    });

    const cols = el('div', 'admin-cols');
    cols.append(topCard, catCard);

    // --- остатки ---
    const stockCard = el('section', 'account-card');
    stockCard.append(el('h2', '', 'Остатки по товарам'), el('p', 'order-meta', 'Количество можно поправить прямо в таблице, изменения сохраняются сразу.'));
    const wrap = el('div', 'table-scroll');
    const table = el('table', 'admin-table');
    const headRow = el('tr');
    ['Товар', 'Раздел', 'Цена', 'Остаток', 'Статус'].forEach(h => headRow.append(el('th', '', h)));
    const thead = el('thead');
    thead.append(headRow);
    const tbody = el('tbody');
    PRODUCTS.forEach(p => {
      const tr = el('tr');
      const input = el('input');
      input.type = 'number';
      input.min = '0';
      input.max = '9999';
      input.value = data.stock[p.id] || 0;
      input.setAttribute('aria-label', 'Остаток: ' + p.name);
      const badge = el('span', 'stock-badge');
      function refresh() {
        const st = stockStatus(p, data.stock[p.id] || 0);
        badge.textContent = st.text;
        badge.className = 'stock-badge ' + st.cls;
      }
      input.addEventListener('change', () => {
        data.stock[p.id] = Math.max(0, parseInt(input.value, 10) || 0);
        input.value = data.stock[p.id];
        saveShopData(data);
        refresh();
      });
      refresh();
      const stockTd = el('td');
      stockTd.append(input);
      const statusTd = el('td');
      statusTd.append(badge);
      tr.append(el('td', '', p.name), el('td', '', p.cat === 'pets' ? 'Морские свинки' : 'Корма и уход'), el('td', '', money(itemPrice({ id: p.id }))), stockTd, statusTd);
      tbody.append(tr);
    });
    table.append(thead, tbody);
    wrap.append(table);
    stockCard.append(wrap);

    root.append(head, tabs, kpis, chartCard, cols, stockCard);
  }

  // ----- профиль -----
  function renderProfile(orders) {
    root.textContent = '';

    const head = el('section', 'account-card account-head');
    const title = el('div');
    title.append(el('h2', '', `Здравствуйте, ${currentUser}!`), el('p', 'order-meta', 'Вы вошли в личный кабинет.'));
    const logout = el('button', '', 'Выйти');
    logout.type = 'button';
    logout.addEventListener('click', () => {
      logoutUser();
      updateAccountLink();
      updateCartBadge();
      renderAuth();
    });
    const buttons = el('div', 'account-buttons');
    const download = el('button', 'btn-outline', 'Скачать мои данные (.txt)');
    download.type = 'button';
    download.addEventListener('click', downloadData);
    buttons.append(download, logout);
    head.append(title, buttons);

    // корзина
    const cartCard = el('section', 'account-card');
    cartCard.append(el('h2', '', 'Сейчас в корзине'));
    const cart = getCart();
    if (cart.length === 0) {
      cartCard.append(el('p', '', 'Корзина пуста.'));
    } else {
      const list = el('ul', 'account-list');
      let total = 0;
      cart.forEach(item => {
        const sum = itemPrice(item) * item.qty;
        total += sum;
        const li = el('li');
        li.append(el('span', '', `${item.name} × ${item.qty}`), el('b', '', formatPrice(sum)));
        list.append(li);
      });
      const link = el('a', 'btn', 'Перейти в корзину');
      link.href = 'cart.html';
      const actions = el('p', 'account-actions');
      actions.append(link);
      cartCard.append(list, el('p', 'account-total', `Итого: ${formatPrice(total)}`), actions);
    }

    // история покупок
    const historyCard = el('section', 'account-card');
    historyCard.append(el('h2', '', 'История покупок'));
    if (!orders.length) {
      historyCard.append(el('p', '', 'Покупок пока нет.'));
    } else {
      orders.slice().reverse().forEach(order => {
        const box = el('article', 'order');
        const date = new Date(order.date).toLocaleString('ru-RU', { dateStyle: 'long', timeStyle: 'short' });
        box.append(el('h3', '', `Заказ №${order.id} от ${date}`));
        const list = el('ul', 'account-list');
        order.items.forEach(item => {
          const li = el('li');
          li.append(el('span', '', `${item.name} × ${item.qty}`), el('b', '', formatPrice(item.price * item.qty)));
          list.append(li);
        });
        box.append(list, el('p', 'account-total', `Итого: ${formatPrice(order.total)}`));
        box.append(el('p', 'order-meta', `Оплата: ${PAYMENTS[order.payment] || order.payment} · ${order.fullname} · ${order.address}`));
        historyCard.append(box);
      });
    }

    root.append(head, cartCard, historyCard);
  }

  const user = syncAuth();
  updateAccountLink();
  updateCartBadge();
  if (user) showAccount(user);
  else renderAuth();
})();
