const CART_KEY = 'cart';
const CHECKOUT_KEY = 'checkout';
const FROM_CART_KEY = 'checkoutFromCart';
const MAX_QTY = 99;

function getCart() {
  try {
    const cart = JSON.parse(localStorage.getItem(CART_KEY)) || [];
    // у старых записей без количества считаем 1
    return cart.map(item => ({ ...item, qty: item.qty || 1 }));
  } catch {
    return [];
  }
}

function saveCart(cart) {
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
  updateCartBadge();
  pushCartToServer(cart);
}

// ===== Личный кабинет: аккаунты хранятся в браузере (localStorage), сервер не нужен =====
const USERS_KEY = 'users';
const SESSION_KEY = 'session';
let currentUser = null; // логин вошедшего пользователя или null

function loadUsers() {
  try {
    const users = JSON.parse(localStorage.getItem(USERS_KEY));
    return users && typeof users === 'object' ? users : {};
  } catch {
    return {};
  }
}

function saveUsers(users) {
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

// Пароль хранится не открытым текстом, а в виде хэша
async function hashPassword(login, password) {
  const text = `pushistaya:${login}:${password}`;
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
  } catch {
    let h = 5381; // запасной вариант, если браузер не поддерживает crypto.subtle
    for (const ch of text) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
    return 'x' + h.toString(16);
  }
}

async function registerUser(login, password) {
  login = login.trim().toLowerCase();
  if (!/^[a-z0-9_.-]{3,32}$/.test(login)) {
    return { error: 'Логин: 3–32 символа, латиница, цифры, «.», «_», «-»' };
  }
  if (login === ADMIN_LOGIN) return { error: 'Этот логин зарезервирован' };
  if (password.length < 6) return { error: 'Пароль должен быть не короче 6 символов' };
  const users = loadUsers();
  if (users[login]) return { error: 'Такой логин уже занят' };
  users[login] = {
    login,
    hash: await hashPassword(login, password),
    created: new Date().toISOString(),
    cart: [],
    orders: [],
  };
  saveUsers(users);
  localStorage.setItem(SESSION_KEY, login);
  return { login };
}

async function loginUser(login, password) {
  login = login.trim().toLowerCase();
  await ensureAdmin();
  const user = loadUsers()[login];
  if (!user || user.hash !== await hashPassword(login, password)) {
    return { error: 'Неверный логин или пароль' };
  }
  localStorage.setItem(SESSION_KEY, login);
  return { login };
}

function logoutUser() {
  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(CART_KEY);
  currentUser = null;
}

// Корзина вошедшего пользователя сохраняется в его аккаунте
function pushCartToServer(cart) {
  if (!currentUser) return;
  const users = loadUsers();
  if (users[currentUser]) {
    users[currentUser].cart = cart;
    saveUsers(users);
  }
}

// Запись заказа в историю покупок вошедшего пользователя
function addOrder({ items, address, fullname, payment }) {
  const users = loadUsers();
  const user = users[currentUser];
  if (!user) return;
  user.orders.push({
    id: user.orders.length + 1,
    date: new Date().toISOString(),
    items: items.map(i => ({ id: i.id, name: i.name, img: i.img, price: i.price, qty: i.qty })),
    total: Math.round(items.reduce((sum, i) => sum + i.price * i.qty, 0) * 100) / 100,
    address, fullname, payment,
  });
  saveUsers(users);
  recordSale(items);
}

// ===== Администратор: остатки и статистика продаж (данные хранятся в браузере) =====
const ADMIN_LOGIN = 'admin';
const ADMIN_DEFAULT_PASSWORD = 'admin123'; // пароль при первом запуске
const SHOP_KEY = 'shopData';

const PRODUCTS = [
  { id: 'black', name: 'Чёрная морская свинка', cat: 'pets' },
  { id: 'white', name: 'Белая морская свинка', cat: 'pets' },
  { id: 'abyssinian', name: 'Абиссинская морская свинка', cat: 'pets' },
  { id: 'texel', name: 'Тексель', cat: 'pets' },
  { id: 'skinny', name: 'Скинни', cat: 'pets' },
  { id: 'peruvian', name: 'Перуанская морская свинка', cat: 'pets' },
  { id: 'silkie', name: 'Силки (шелти)', cat: 'pets' },
  { id: 'coronet', name: 'Коронет', cat: 'pets' },
  { id: 'american', name: 'Американская морская свинка', cat: 'pets' },
  { id: 'hay', name: 'Сено Vitapol Vita Herbal 800 г', cat: 'goods' },
  { id: 'pellets', name: 'Корм Padovan Grandmix Cavie 850 г', cat: 'goods' },
  { id: 'veggies', name: 'Сушёные овощи и фрукты AnimAll', cat: 'goods' },
  { id: 'treat', name: 'Лакомство Vitapol Smakers', cat: 'goods' },
  { id: 'bottle', name: 'Поилка Trixie 100 мл', cat: 'goods' },
  { id: 'bowl', name: 'Керамическая миска Trixie', cat: 'goods' },
  { id: 'house', name: 'Деревянный домик Trixie Bjork', cat: 'goods' },
  { id: 'bed', name: 'Подвесной лежак-домик Trixie', cat: 'goods' },
  { id: 'litter', name: 'Наполнитель Chipsi Classic 15 л', cat: 'goods' },
  { id: 'house2', name: 'Деревянный домик «Мечта»', cat: 'goods' },
];

function isAdmin() {
  return currentUser === ADMIN_LOGIN;
}

// Аккаунт администратора создаётся автоматически (логин admin)
async function ensureAdmin() {
  const users = loadUsers();
  if (users[ADMIN_LOGIN]) return;
  users[ADMIN_LOGIN] = {
    login: ADMIN_LOGIN,
    hash: await hashPassword(ADMIN_LOGIN, ADMIN_DEFAULT_PASSWORD),
    created: new Date().toISOString(),
    cart: [],
    orders: [],
  };
  saveUsers(users);
}

function seededRandom(a) {
  return function () {
    a |= 0;
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function saveShopData(data) {
  localStorage.setItem(SHOP_KEY, JSON.stringify(data));
}

// Пробные данные: остатки по товарам и продажи за последние 90 дней
function seedShopData() {
  const rnd = seededRandom(20261114);
  const pick = n => Math.floor(rnd() * n);
  const pets = PRODUCTS.filter(p => p.cat === 'pets');
  const goods = PRODUCTS.filter(p => p.cat === 'goods');

  const stock = {};
  PRODUCTS.forEach(p => {
    stock[p.id] = p.cat === 'pets' ? 2 + pick(9) : 12 + pick(110);
  });
  // несколько товаров с низким остатком или без остатка — чтобы было что показывать
  Object.assign(stock, { skinny: 1, peruvian: 2, treat: 4, bottle: 0 });

  const sales = [];
  const now = new Date();
  for (let d = 89; d >= 0; d--) {
    const day = new Date(now);
    day.setDate(now.getDate() - d);
    const weekend = day.getDay() === 0 || day.getDay() === 6;
    const lines = 2 + pick(4) + (weekend ? 2 : 0);
    for (let i = 0; i < lines; i++) {
      const isPet = rnd() < 0.18;
      const list = isPet ? pets : goods;
      const product = list[pick(list.length)];
      const date = new Date(day);
      date.setHours(9 + pick(11), pick(60), 0, 0);
      sales.push({
        date: date.toISOString(),
        id: product.id,
        qty: isPet ? 1 + (rnd() < 0.2 ? 1 : 0) : 1 + pick(4),
        price: itemPrice({ id: product.id }),
        src: 'test',
      });
    }
  }

  const data = { stock, sales };
  saveShopData(data);
  return data;
}

function loadShopData() {
  try {
    const data = JSON.parse(localStorage.getItem(SHOP_KEY));
    if (data && data.stock && Array.isArray(data.sales)) return data;
  } catch {
    // повреждённые данные — создаём заново
  }
  return seedShopData();
}

// Реальный заказ: списываем остатки и добавляем строки в статистику продаж
function recordSale(items) {
  const data = loadShopData();
  const date = new Date().toISOString();
  items.forEach(item => {
    if (!item.id || !(item.id in data.stock)) return;
    data.stock[item.id] = Math.max(0, data.stock[item.id] - item.qty);
    data.sales.push({ date, id: item.id, qty: item.qty, price: item.price, src: 'order' });
  });
  saveShopData(data);
}

// Определяем, кто вошёл, и подтягиваем его корзину. Возвращает данные пользователя или null.
function syncAuth() {
  const login = localStorage.getItem(SESSION_KEY);
  const user = login ? loadUsers()[login] : null;
  if (!user) {
    currentUser = null;
    return null;
  }
  currentUser = login;
  const local = getCart();
  if (user.cart.length === 0 && local.length > 0) {
    // товары, которые гость набрал до входа, переносим в его корзину
    pushCartToServer(local);
    user.cart = local;
  } else {
    localStorage.setItem(CART_KEY, JSON.stringify(user.cart));
  }
  return user;
}

function updateAccountLink() {
  const link = document.getElementById('account-link');
  if (!link) return;
  link.textContent = currentUser ? `👤 ${currentUser}` : 'Личный кабинет';
}

// Цифра с общим количеством товаров на значке тележки
function updateCartBadge() {
  const link = document.querySelector('.cart-link');
  if (!link) return;

  let badge = link.querySelector('.cart-badge');
  if (!badge) {
    badge = document.createElement('span');
    badge.className = 'cart-badge';
    link.append(badge);
  }

  const total = getCart().reduce((sum, item) => sum + item.qty, 0);
  badge.textContent = total;
  badge.hidden = total === 0;
  link.setAttribute('aria-label', total ? `Корзина, товаров: ${total}` : 'Корзина');
}

function addToCart(figure, qty) {
  const cart = getCart();
  const id = figure.dataset.id;
  const existing = cart.find(item => item.id === id);
  if (existing) {
    existing.qty = Math.min(existing.qty + qty, MAX_QTY);
  } else {
    cart.push({
      id,
      name: figure.dataset.name,
      img: figure.dataset.img,
      price: Number(figure.dataset.price),
      qty,
    });
  }
  saveCart(cart);
}

// Всплывающее уведомление «Добавлено в корзину» со ссылкой на корзину
let toastEl = null;
let toastTimer = null;

function showAddedToast(name, qty) {
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.className = 'toast';
    toastEl.setAttribute('role', 'status');
    toastEl.setAttribute('aria-live', 'polite');
    document.body.append(toastEl);
  }

  toastEl.textContent = '';
  const text = document.createElement('span');
  text.className = 'toast-text';
  text.textContent = `Добавлено в корзину: ${name} × ${qty}`;
  const link = document.createElement('a');
  link.className = 'toast-link';
  link.href = 'cart.html';
  link.textContent = 'Перейти в корзину';
  toastEl.append(text, link);

  // перезапуск анимации, если уведомление уже было на экране
  toastEl.classList.remove('is-visible');
  void toastEl.offsetWidth;
  toastEl.classList.add('is-visible');

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 4000);
}

// Блок «− 1 +». onChange вызывается при каждом изменении количества.
function createQty(initial, onChange) {
  let value = initial;

  const wrap = document.createElement('div');
  wrap.className = 'qty';

  const minus = document.createElement('button');
  minus.type = 'button';
  minus.className = 'qty-btn';
  minus.textContent = '−';
  minus.setAttribute('aria-label', 'Уменьшить количество');

  const output = document.createElement('span');
  output.className = 'qty-value';

  const plus = document.createElement('button');
  plus.type = 'button';
  plus.className = 'qty-btn';
  plus.textContent = '+';
  plus.setAttribute('aria-label', 'Увеличить количество');

  function update() {
    output.textContent = value;
    minus.disabled = value <= 1;
    plus.disabled = value >= MAX_QTY;
  }

  minus.addEventListener('click', () => {
    if (value > 1) {
      value--;
      update();
      if (onChange) onChange(value);
    }
  });

  plus.addEventListener('click', () => {
    if (value < MAX_QTY) {
      value++;
      update();
      if (onChange) onChange(value);
    }
  });

  update();
  wrap.append(minus, output, plus);
  return { el: wrap, get: () => value };
}

// «Купить сейчас» — сразу на оформление заказа, минуя корзину
function buyNow(figure, qty) {
  sessionStorage.removeItem(FROM_CART_KEY);
  sessionStorage.setItem(CHECKOUT_KEY, JSON.stringify([{
    id: figure.dataset.id,
    name: figure.dataset.name,
    img: figure.dataset.img,
    price: Number(figure.dataset.price),
    qty,
  }]));
  window.location.href = 'checkout.html';
}

// Окно с подробной информацией о товаре
let productDialog = null;

function openProduct(figure) {
  if (!productDialog) {
    productDialog = document.createElement('dialog');
    productDialog.className = 'product-dialog';
    productDialog.addEventListener('click', event => {
      if (event.target === productDialog) productDialog.close();
    });
    document.body.append(productDialog);
  }

  const dialog = productDialog;
  dialog.innerHTML = '';

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'info-close';
  close.setAttribute('aria-label', 'Закрыть');
  close.textContent = '×';
  close.addEventListener('click', () => dialog.close());

  const img = document.createElement('img');
  img.className = 'pd-img';
  img.src = figure.dataset.img;
  img.alt = figure.dataset.name;
  if (figure.dataset.img.startsWith('img/')) img.classList.add('pd-img-contain');

  const title = document.createElement('h2');
  title.className = 'pd-title';
  title.textContent = figure.dataset.name;

  const price = document.createElement('p');
  price.className = 'pd-price';
  price.textContent = figure.querySelector('.card-price').textContent;

  const qty = createQty(1);

  const buy = document.createElement('button');
  buy.type = 'button';
  buy.className = 'buy-now';
  buy.textContent = 'купить сейчас';
  buy.addEventListener('click', () => buyNow(figure, qty.get()));

  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'add-to-cart';
  add.textContent = 'добавить в корзину';
  add.addEventListener('click', () => {
    const count = qty.get();
    addToCart(figure, count);
    dialog.close();
    showAddedToast(figure.dataset.name, count);
  });

  const actions = document.createElement('div');
  actions.className = 'actions';
  actions.append(buy, add);

  const buyRow = document.createElement('div');
  buyRow.className = 'pd-buy';
  buyRow.append(price, qty.el);

  const info = document.createElement('section');
  info.className = 'pd-info';
  const infoTitle = document.createElement('h3');
  infoTitle.textContent = 'О товаре';
  info.append(infoTitle);

  if (figure.dataset.info) {
    const text = document.createElement('p');
    text.textContent = figure.dataset.info;
    info.append(text);
  }

  if (figure.dataset.facts) {
    const list = document.createElement('ul');
    figure.dataset.facts.split('|').forEach(fact => {
      const li = document.createElement('li');
      li.textContent = fact;
      list.append(li);
    });
    info.append(list);
  }

  dialog.append(close, img, title, buyRow, actions, info);
  dialog.showModal();
  dialog.scrollTop = 0;
}

function formatPrice(n) {
  return `${Math.round(n * 100) / 100} к.руб.`;
}

// Цены на случай, если товар лёг в корзину раньше, чем мы стали хранить цену
const FALLBACK_PRICES = {
  black: 8000, white: 9000, abyssinian: 11000, texel: 12000, skinny: 15000,
  peruvian: 13000, silkie: 12000, coronet: 14000, american: 8500,
  hay: 1, pellets: 1.5, veggies: 1, treat: 1, bottle: 1.5,
  bowl: 1, house: 4, bed: 3, litter: 2, house2: 3,
};

function itemPrice(item) {
  return Number.isFinite(item.price) ? item.price : (FALLBACK_PRICES[item.id] || 0);
}

function renderCheckout() {
  const list = document.getElementById('checkout-list');
  const empty = document.getElementById('checkout-empty');
  const totalBox = document.getElementById('checkout-total');

  let items = [];
  try {
    items = JSON.parse(sessionStorage.getItem(CHECKOUT_KEY)) || [];
  } catch {
    items = [];
  }

  empty.hidden = items.length > 0;
  totalBox.hidden = items.length === 0;

  let total = 0;
  items.forEach(item => {
    const sum = item.price * item.qty;
    total += sum;

    const row = document.createElement('figure');
    row.className = 'cart-item checkout-item';

    const img = document.createElement('img');
    img.className = 'cart-thumb';
    img.src = item.img;
    img.alt = item.name;
    if (item.img.startsWith('img/')) img.classList.add('cart-thumb-contain');

    const info = document.createElement('div');
    info.className = 'cart-info';
    const name = document.createElement('h3');
    name.className = 'cart-name';
    name.textContent = item.name;
    const unit = document.createElement('p');
    unit.className = 'cart-unit';
    unit.textContent = `${formatPrice(item.price)} за шт.`;
    info.append(name, unit);

    const count = document.createElement('p');
    count.className = 'cart-qty-label';
    count.textContent = `${item.qty} шт.`;

    const line = document.createElement('p');
    line.className = 'cart-line';
    line.textContent = formatPrice(sum);

    row.append(img, info, count, line);
    list.append(row);
  });

  totalBox.textContent = '';
  const totalLabel = document.createElement('span');
  totalLabel.textContent = 'Итого';
  const totalValue = document.createElement('strong');
  totalValue.textContent = formatPrice(total);
  totalBox.append(totalLabel, totalValue);

  const form = document.getElementById('order-form');
  form.hidden = items.length === 0;
  form.addEventListener('submit', event => {
    event.preventDefault();
    const done = document.getElementById('order-done');

    if (currentUser) {
      // вошедшему пользователю заказ записывается в историю покупок
      const fields = new FormData(form);
      addOrder({
        items,
        address: fields.get('address'),
        fullname: fields.get('fullname'),
        payment: fields.get('payment'),
      });
    } else {
      done.textContent = 'Спасибо! Ваш заказ принят. Войдите в личный кабинет, чтобы сохранять историю покупок.';
    }

    form.hidden = true;
    done.hidden = false;
    sessionStorage.removeItem(CHECKOUT_KEY);
    // заказ оформлен из корзины — очищаем её
    if (sessionStorage.getItem(FROM_CART_KEY)) {
      sessionStorage.removeItem(FROM_CART_KEY);
      saveCart([]);
    }
  });
}

function renderCart() {
  const list = document.getElementById('cart-list');
  const empty = document.getElementById('cart-empty');
  const summary = document.getElementById('cart-summary');
  const countBox = document.getElementById('cart-count');
  const totalBox = document.getElementById('cart-total');
  const checkoutBtn = document.getElementById('cart-checkout');

  // Пересчёт количества и общей суммы по содержимому корзины
  function updateSummary() {
    const cart = getCart();
    const count = cart.reduce((sum, item) => sum + item.qty, 0);
    const total = cart.reduce((sum, item) => sum + itemPrice(item) * item.qty, 0);
    summary.hidden = cart.length === 0;
    empty.hidden = cart.length > 0;
    countBox.textContent = `${count} шт.`;
    totalBox.textContent = formatPrice(total);
  }

  list.innerHTML = '';
  getCart().forEach(item => {
    const unit = itemPrice(item);

    const row = document.createElement('figure');
    row.className = 'cart-item';

    const img = document.createElement('img');
    img.className = 'cart-thumb';
    img.src = item.img;
    img.alt = item.name;
    if (item.img.startsWith('img/')) img.classList.add('cart-thumb-contain');

    const info = document.createElement('div');
    info.className = 'cart-info';
    const name = document.createElement('h3');
    name.className = 'cart-name';
    name.textContent = item.name;
    const unitPrice = document.createElement('p');
    unitPrice.className = 'cart-unit';
    unitPrice.textContent = `${formatPrice(unit)} за шт.`;
    info.append(name, unitPrice);

    const line = document.createElement('p');
    line.className = 'cart-line';
    line.textContent = formatPrice(unit * item.qty);

    const qty = createQty(item.qty, value => {
      const current = getCart();
      const found = current.find(c => c.id === item.id);
      if (found) {
        found.qty = value;
        saveCart(current);
      }
      line.textContent = formatPrice(unit * value);
      updateSummary();
    });

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'cart-remove';
    remove.textContent = '×';
    remove.title = 'Убрать из корзины';
    remove.setAttribute('aria-label', `Убрать из корзины: ${item.name}`);
    remove.addEventListener('click', () => {
      saveCart(getCart().filter(c => c.id !== item.id));
      row.remove();
      updateSummary();
    });

    row.append(img, info, qty.el, line, remove);
    list.append(row);
  });

  updateSummary();

  // «Оформить заказ» — передаём всю корзину на страницу оформления
  checkoutBtn.addEventListener('click', () => {
    const items = getCart().map(item => ({
      id: item.id,
      name: item.name,
      img: item.img,
      price: itemPrice(item),
      qty: item.qty,
    }));
    if (items.length === 0) return;
    sessionStorage.setItem(CHECKOUT_KEY, JSON.stringify(items));
    sessionStorage.setItem(FROM_CART_KEY, '1');
    window.location.href = 'checkout.html';
  });
}

// ===== Общая шапка и окно «О магазине» — одинаковые на всех страницах =====
const LOGO_URL = 'photos/logo.jpg';

function renderSiteChrome() {
  const page = location.pathname.split('/').pop() || 'index.html';
  const current = name => (page === name ? ' aria-current="page"' : '');

  const header = document.getElementById('site-header');
  if (header) {
    header.innerHTML = `
    <a class="logo" href="index.html?home" aria-label="На главную">
      <img src="${LOGO_URL}" alt="Логотип: морская свинка">
    </a>
    <a class="brand" href="index.html?home">Пушистая свинка</a>
    <a class="cart-link" href="cart.html" aria-label="Корзина" title="Корзина">
      <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="9" cy="20" r="1.5"/>
        <circle cx="18" cy="20" r="1.5"/>
        <path d="M2 3h3l2.7 12.4a1 1 0 0 0 1 .8h9.6a1 1 0 0 0 1-.8L21 7H6"/>
      </svg>
    </a>
    <nav class="nav">
      <a class="nav-home" href="index.html?home">← На главную</a>
      <a href="shop.html"${current('shop.html')}>Морские свинки</a>
      <a href="care.html"${current('care.html')}>Корма и уход</a>
      <a href="account.html" id="account-link"${current('account.html')}>Личный кабинет</a>
      <button type="button" class="nav-info" id="info-open">О магазине и контакты</button>
      <div class="settings">
        <button type="button" class="settings-btn" aria-label="Настройки" title="Настройки" aria-haspopup="true" aria-expanded="false">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3"/>
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
          </svg>
        </button>
        <div class="settings-menu" role="menu" hidden>
          <h2 class="settings-title">Настройки</h2>
          <button type="button" class="settings-item" data-action="help">
            <span class="settings-ico" aria-hidden="true">❓</span><span class="settings-label">Помощь</span>
          </button>
          <button type="button" class="settings-item" data-action="themes" aria-expanded="false">
            <span class="settings-ico" aria-hidden="true">🎨</span><span class="settings-label">Цветовая гамма</span><span class="settings-chev" aria-hidden="true">›</span>
          </button>
          <div class="theme-list" hidden></div>
          <div class="settings-row">
            <span class="settings-ico" aria-hidden="true">🔤</span><span class="settings-label">Размер текста</span>
            <div class="seg"></div>
          </div>
          <div class="settings-row">
            <span class="settings-ico" aria-hidden="true">✨</span><span class="settings-label">Анимации</span>
            <button type="button" class="switch" role="switch" aria-checked="true" aria-label="Анимации"><span class="switch-knob"></span></button>
          </div>
          <button type="button" class="settings-item settings-reset" data-action="reset">
            <span class="settings-ico" aria-hidden="true">↺</span><span class="settings-label">Сбросить настройки</span>
          </button>
        </div>
      </div>
    </nav>`;
  }

  const footer = document.querySelector('footer');
  if (footer && !footer.children.length) {
    footer.innerHTML = `
    <div class="footer-inner">
      <div>
        <div class="footer-brand">Пушистая свинка</div>
        <p>Магазин морских свинок: питомцы, корм и всё для их уюта.</p>
      </div>
      <div>
        <h3>Разделы</h3>
        <ul>
          <li><a href="shop.html">Морские свинки</a></li>
          <li><a href="care.html">Корма и уход</a></li>
          <li><a href="cart.html">Корзина</a></li>
        </ul>
      </div>
      <div>
        <h3>Аккаунт</h3>
        <ul>
          <li><a href="account.html">Личный кабинет</a></li>
          <li><a href="index.html?home">На главную</a></li>
        </ul>
      </div>
      <small class="footer-copy">© ${new Date().getFullYear()} Пушистая свинка</small>
    </div>`;
  }

  const dialog = document.createElement('dialog');
  dialog.id = 'info-dialog';
  dialog.className = 'info-dialog';
  dialog.setAttribute('aria-labelledby', 'info-title');
  // TODO: заменить контакты на настоящие контакты магазина
  dialog.innerHTML = `
    <button type="button" class="info-close" id="info-close" aria-label="Закрыть">×</button>
    <h2 id="info-title">О магазине «Пушистая свинка»</h2>
    <p class="info-lead">Мы продаём морских свинок и всё необходимое для их жизни: корм, сено, домики, лежанки и аксессуары.</p>

    <h3>Что у нас есть</h3>
    <ul class="info-list">
      <li>9 пород морских свинок — цены от 8 000 ₽</li>
      <li>Корма, сено, гранулы и лакомства</li>
      <li>Домики, лежанки, поилки, миски и наполнитель</li>
      <li>Советы по уходу — в разделе «Корма и уход»</li>
    </ul>

    <h3>Как заказать</h3>
    <ul class="info-list">
      <li>Добавьте товар в корзину или нажмите «купить сейчас»</li>
      <li>Укажите адрес и ФИО при оформлении заказа</li>
      <li>В личном кабинете сохраняются корзина и история покупок</li>
      <li>Оплата: банковской картой, наличными при получении или переводом</li>
    </ul>

    <h3>Контакты</h3>
    <ul class="info-contacts">
      <li><span>Телефон</span> <a href="tel:+70000000000">+7 (000) 000-00-00</a></li>
      <li><span>Email</span> <a href="mailto:info@example.com">info@example.com</a></li>
      <li><span>Адрес</span> г. Ваш город, ул. Ваша улица, 1</li>
      <li><span>Время работы</span> ежедневно, 10:00–20:00</li>
    </ul>`;
  document.body.append(dialog);

  const openBtn = document.getElementById('info-open');
  if (openBtn) openBtn.addEventListener('click', () => dialog.showModal());
  dialog.querySelector('#info-close').addEventListener('click', () => dialog.close());
  // закрытие по клику на затемнённый фон
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });

  initSettings();
}

// ===== Настройки сайта: цветовая гамма, размер текста, анимации, помощь =====
const THEMES = [
  { id: 'day',   name: 'Дневная', bg: '#f1e7d4', primary: '#6b4a2f', accent: '#c9ad82' },
  { id: 'night', name: 'Ночная',  bg: '#0f1117', primary: '#5666e0', accent: '#8c98f5' },
  { id: 'pink',  name: 'Розовая', bg: '#fdeef2', primary: '#c2477a', accent: '#f2a7c3' },
  { id: 'blue',  name: 'Голубая', bg: '#e8f2fb', primary: '#2f6fa8', accent: '#8fc1e3' },
];

const TEXT_SIZES = [
  { value: '0.9',  label: 'A−', title: 'Мельче' },
  { value: '1',    label: 'A',  title: 'Обычный' },
  { value: '1.15', label: 'A+', title: 'Крупнее' },
];

function loadSetting(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value;
  } catch {
    return fallback;
  }
}

function saveSetting(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // без localStorage настройка действует до перезагрузки страницы
  }
}

function applyTheme(id) {
  const root = document.documentElement;
  if (id === 'day') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', id);
  saveSetting('theme', id);
}

function applyTextSize(value) {
  const root = document.documentElement;
  if (value === '1') root.style.removeProperty('--text-scale');
  else root.style.setProperty('--text-scale', value);
  saveSetting('textScale', value);
}

function applyMotion(on) {
  const root = document.documentElement;
  if (on) root.removeAttribute('data-motion');
  else root.setAttribute('data-motion', 'off');
  saveSetting('motion', on ? 'on' : 'off');
}

function currentTheme() {
  const value = document.documentElement.getAttribute('data-theme');
  return THEMES.some(t => t.id === value) ? value : 'day';
}

function currentTextSize() {
  return document.documentElement.style.getPropertyValue('--text-scale').trim() || '1';
}

function motionOn() {
  return document.documentElement.getAttribute('data-motion') !== 'off';
}

// Окно «Помощь»
function createHelpDialog() {
  const dialog = document.createElement('dialog');
  dialog.id = 'help-dialog';
  dialog.className = 'info-dialog';
  dialog.setAttribute('aria-labelledby', 'help-title');
  dialog.innerHTML = `
    <button type="button" class="info-close" aria-label="Закрыть">×</button>
    <h2 id="help-title">Помощь</h2>
    <p class="info-lead">Коротко о том, как пользоваться сайтом.</p>

    <h3>Как выбрать товар</h3>
    <ul class="info-list">
      <li>Откройте «Морские свинки» или «Корма и уход» в меню сверху</li>
      <li>Нажмите на фото товара, чтобы увидеть описание и характеристики</li>
      <li>Количество меняется кнопками «−» и «+»</li>
    </ul>

    <h3>Как оформить заказ</h3>
    <ul class="info-list">
      <li>Нажмите «добавить в корзину» и откройте корзину значком тележки</li>
      <li>В корзине проверьте товары и общую сумму, затем нажмите «Оформить заказ»</li>
      <li>Заполните адрес, ФИО, выберите способ оплаты и подтвердите заказ</li>
      <li>«Купить сейчас» ведёт сразу к оформлению, минуя корзину</li>
    </ul>

    <h3>Внешний вид сайта</h3>
    <ul class="info-list">
      <li>Значок шестерёнки в шапке открывает настройки</li>
      <li>«Цветовая гамма» — дневная, ночная, розовая или голубая</li>
      <li>Можно увеличить текст и отключить анимации</li>
      <li>«Сбросить настройки» возвращает всё как было</li>
    </ul>

    <h3>Остались вопросы?</h3>
    <p class="info-lead">Контакты магазина — по кнопке «О магазине и контакты» в шапке.</p>`;
  document.body.append(dialog);

  dialog.querySelector('.info-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
  return dialog;
}

// Меню настроек в шапке
function initSettings() {
  const root = document.querySelector('.settings');
  if (!root) return;

  const button = root.querySelector('.settings-btn');
  const menu = root.querySelector('.settings-menu');
  const themeToggle = root.querySelector('[data-action="themes"]');
  const themeList = root.querySelector('.theme-list');
  const sizeBox = root.querySelector('.seg');
  const motionSwitch = root.querySelector('[role="switch"]');

  const helpDialog = createHelpDialog();

  // варианты цветовой гаммы
  THEMES.forEach(theme => {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'theme-opt';
    option.dataset.theme = theme.id;
    option.innerHTML = `
      <span class="swatch" style="background: linear-gradient(135deg, ${theme.bg} 0 50%, ${theme.primary} 50% 100%); border-color: ${theme.accent}"></span>
      <span class="theme-name">${theme.name}</span>
      <span class="theme-check" aria-hidden="true">✓</span>`;
    option.addEventListener('click', () => {
      applyTheme(theme.id);
      sync();
    });
    themeList.append(option);
  });

  // размер текста
  TEXT_SIZES.forEach(size => {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'seg-btn';
    option.dataset.size = size.value;
    option.textContent = size.label;
    option.title = size.title;
    option.setAttribute('aria-label', `Размер текста: ${size.title}`);
    option.addEventListener('click', () => {
      applyTextSize(size.value);
      sync();
    });
    sizeBox.append(option);
  });

  motionSwitch.addEventListener('click', () => {
    applyMotion(!motionOn());
    sync();
  });

  root.querySelector('[data-action="reset"]').addEventListener('click', () => {
    applyTheme('day');
    applyTextSize('1');
    applyMotion(true);
    sync();
  });

  root.querySelector('[data-action="help"]').addEventListener('click', () => {
    closeMenu();
    helpDialog.showModal();
  });

  themeToggle.addEventListener('click', () => {
    const open = themeList.hidden;
    themeList.hidden = !open;
    themeToggle.setAttribute('aria-expanded', String(open));
  });

  function openMenu() {
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
  }

  function closeMenu() {
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
  }

  button.addEventListener('click', () => {
    if (menu.hidden) openMenu();
    else closeMenu();
  });

  // закрытие по клику вне меню и по Esc
  document.addEventListener('click', event => {
    if (!menu.hidden && !root.contains(event.target)) closeMenu();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !menu.hidden) {
      closeMenu();
      button.focus();
    }
  });

  // отметки выбранных значений
  function sync() {
    const theme = currentTheme();
    themeList.querySelectorAll('.theme-opt').forEach(el => {
      const active = el.dataset.theme === theme;
      el.classList.toggle('is-active', active);
      el.setAttribute('aria-pressed', String(active));
    });
    const size = currentTextSize();
    sizeBox.querySelectorAll('.seg-btn').forEach(el => {
      const active = el.dataset.size === size;
      el.classList.toggle('is-active', active);
      el.setAttribute('aria-pressed', String(active));
    });
    motionSwitch.setAttribute('aria-checked', String(motionOn()));
  }

  sync();
}

document.addEventListener('DOMContentLoaded', () => {
  renderSiteChrome();
  updateCartBadge();

  // выясняем, вошёл ли пользователь; до этого корзина показывает локальные данные
  syncAuth();
  updateAccountLink();
  updateCartBadge();

  // Страница с каталогом: выбор количества и кнопки под картинками
  document.querySelectorAll('.gallery figure[data-id]').forEach(figure => {
    const qty = createQty(1);
    figure.insertBefore(qty.el, figure.querySelector('.actions'));

    figure.querySelector('.add-to-cart').addEventListener('click', () => {
      const count = qty.get();
      addToCart(figure, count);
      showAddedToast(figure.dataset.name, count);
    });

    // «Купить сейчас» — сразу на оформление заказа, минуя корзину
    figure.querySelector('.buy-now').addEventListener('click', () => {
      buyNow(figure, qty.get());
    });

    // Клик по картинке открывает подробную карточку товара
    const img = figure.querySelector('.hero-img');
    img.classList.add('zoomable');
    img.tabIndex = 0;
    img.setAttribute('role', 'button');
    img.setAttribute('aria-label', `Подробнее: ${figure.dataset.name}`);
    img.addEventListener('click', () => openProduct(figure));
    img.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openProduct(figure);
      }
    });
  });

  // Страница оформления заказа
  if (document.getElementById('checkout-list')) {
    renderCheckout();
  }

  // Страница корзины
  if (document.getElementById('cart-list')) {
    renderCart();
  }
});
