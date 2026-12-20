(() => {
  'use strict';

  const products = Array.isArray(window.LB_PRODUCTS) ? window.LB_PRODUCTS : [];
  const contacts = window.LB_CONTACTS || {};
  const productById = new Map(products.map(product => [product.id, product]));
  const categoryArt = {
    'Смарт-очки': { key: 'glasses', icon: 'camera', image: 'images/category-glasses.webp' },
    'Смарт-часы': { key: 'watches', icon: 'watch', image: 'images/category-watches.webp' },
    'Для ухода': { key: 'care', icon: 'stars', image: 'images/category-care.webp' },
    'Для дома': { key: 'home', icon: 'house', image: 'images/category-home.webp' }
  };
  const categories = [...new Set(products.map(product => product.category))].map(name => ({
    key: categoryArt[name]?.key || name,
    name
  }));
  const homeAndCare = { key: 'home-and-care', name: 'Дом и уход' };
  const scenes = {
    glasses: { image: 'images/scene-glasses.webp', category: 'glasses', cta: 'Смотреть очки' },
    watches: { image: 'images/scene-watches.webp', category: 'watches', cta: 'Смотреть часы' },
    home: { image: 'images/scene-home.webp', category: homeAndCare.key, cta: 'Смотреть технику' }
  };

  const byId = id => document.getElementById(id);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));
  const icon = name => `<i class="icon i-${name}" aria-hidden="true"></i>`;
  const money = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const knownPrice = product => Number.isFinite(product.price) && product.price >= 0;
  const priceLabel = product => knownPrice(product) ? money.format(product.price) : 'Цена по запросу';
  const getSpecs = product => (product.specs || []).map(spec => Array.isArray(spec) ? spec : ['', spec]);

  const storage = {
    cart: 'life-balance-cart-v2',
    legacyCart: 'life-balance-cart',
    favorites: 'life-balance-favorites-v1'
  };

  function read(key) {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  }

  function save(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Shopping still works for the current visit.
    }
  }

  function readCart() {
    const stored = read(storage.cart);
    const old = read(storage.legacyCart);
    const pairs = stored && typeof stored === 'object' && !Array.isArray(stored)
      ? Object.entries(stored)
      : (Array.isArray(old) ? old.map(id => [id, 1]) : []);
    return new Map(pairs.filter(([id, quantity]) => productById.has(id) && Number.isInteger(quantity) && quantity > 0)
      .map(([id, quantity]) => [id, Math.min(quantity, 99)]));
  }

  function readFavorites() {
    const stored = read(storage.favorites);
    return new Set(Array.isArray(stored) ? stored.filter(id => productById.has(id)) : []);
  }

  let cart = readCart();
  let favorites = readFavorites();
  const compare = new Set();
  let catalogCategory = 'all';
  let catalogQuery = '';
  let scene = 'glasses';
  let toastTimer;
  let view = null;
  let checkoutDraft = { city: '', comment: '' };
  let dialogOpener;

  const dialog = byId('shop-dialog');
  const dialogTitle = byId('dialog-title');
  const dialogContent = byId('dialog-content');
  const grid = byId('product-grid');
  const catalogSearch = byId('catalog-search');
  const sorting = byId("sorting");
  sorting.addEventListener("change", renderCatalog);
  const photoResults = new Map();

  function notify(message) {
    const toast = byId(dialog.open ? 'dialog-toast' : 'toast');
    clearTimeout(toastTimer);
    document.querySelectorAll('.toast.visible').forEach(active => active.classList.remove('visible'));
    toast.textContent = message;
    toast.classList.add('visible');
    toastTimer = setTimeout(() => toast.classList.remove('visible'), 2700);
  }

  function localOrHttps(path) {
    if (typeof path !== 'string') return false;
    if (path.startsWith('https://')) return true;
    return /^(?:\.\/)?images\//.test(path) && !path.split('/').includes('..');
  }

  for (const product of products) {
    photoResults.set(product.id, [...new Set(product.images.filter(localOrHttps))]);
  }
  document.addEventListener('error', event => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement)) return;
    const path = img.getAttribute('src');
    const product = products.find(item => photoResults.get(item.id).includes(path));
    if (!product) return;
    const remaining = photoResults.get(product.id).filter(src => src !== path);
    photoResults.set(product.id, remaining);
    document.querySelectorAll('[data-media-product]').forEach(el => {
      if (el.dataset.mediaProduct === product.id) el.outerHTML = media(product, el.classList.contains('media-mini') ? 'mini' : 'card');
    });
    if (dialog.open && view?.id === product.id) {
      view.photoIndex = 0;
      if (view.name === 'zoom') openPanel(view.back);
      else updateGallery();
    }
  }, true);

  function media(product, size = 'card') {
    const photo = photoResults.get(product.id)?.[0];
    const picture = photo || categoryArt[product.category]?.image;
    const note = photo || size === 'mini' ? '' : '<span class="media-note">Иллюстрация категории</span>';
    const image = picture
      ? `<img src="${escape(picture)}" alt="" loading="lazy" width="630" height="624">`
      : icon('image');
    return `<span class="product-media media-${size}${photo ? ' has-photo' : ''}" data-media-product="${escape(product.id)}">${image}${picture ? note : ''}</span>`;
  }

  function matchesQuery(product, query) {
    const normalize = text => String(text || '').toLocaleLowerCase('ru').replaceAll('ё', 'е');
    const words = normalize(query).trim().split(/\s+/).filter(Boolean);
    const brands = {glasses:'ray-ban rayban рей бен рейбан мета meta',garmin:'garmin',ultra:'apple эпл',dryer:'dyson дайсон фен hd15',vacuum:'dyson дайсон v15s'};
    const haystack = normalize([brands[product.id],product.title, product.subtitle, product.category, product.aliases, ...getSpecs(product).flat()].join(' '));
    return words.every(word => haystack.includes(word));
  }

  function categoryMatch(product, key) {
    const category = categoryArt[product.category]?.key || product.category;
    if (key === homeAndCare.key) return category === 'home' || category === 'care';
    return key === 'all' || key === category;
  }

  function compareEligible(product) {
    return product.category === 'Смарт-часы' && products.filter(item => item.category === product.category).length > 1;
  }

  function favoriteButton(product) {
    return `<button type="button" class="icon-button media-action" data-favorite="${escape(product.id)}" aria-label="В избранное: ${escape(product.title)}" aria-pressed="false" title="Избранное">${icon('heart')}</button>`;
  }

  function compareButton(product) {
    if (!compareEligible(product)) return '';
    return `<button type="button" class="icon-button media-action" data-compare="${escape(product.id)}" aria-label="Сравнить: ${escape(product.title)}" aria-pressed="false" title="Сравнение">${icon('compare')}</button>`;
  }

  function buyButton(product, detail = false) {
    return `<button type="button" class="button button-accent${detail ? ' detail-add' : ''}" data-add="${escape(product.id)}">${icon('bag')}<span>В корзину</span></button>`;
  }

  function productCard(product) {
    const id = escape(product.id);
    const title = escape(product.title);
    const specs = getSpecs(product).slice(0, 3).map(([, value]) => `<span>${escape(value)}</span>`).join('');
    return `<article class="product">
      <div class="product-stage">
        <button type="button" class="product-open" data-product="${id}" aria-label="Открыть товар: ${title}">${media(product)}</button>
        <div class="product-tools" data-photos="${product.images.length} фото">${favoriteButton(product)}${compareButton(product)}</div>
      </div>
      <div class="product-body">
        <div class="product-category"><span>${escape(product.category)}</span><span>${escape(product.tag)}</span></div>
        <h3><button type="button" data-product="${id}">${title}</button></h3>
        <p class="product-summary">${escape(product.subtitle)}</p>
        <div class="spec-chips">${specs}</div>
        <div class="product-purchase">
          <span class="price">${escape(priceLabel(product))}</span>
          ${buyButton(product)}
        </div>
      </div>
    </article>`;
  }

  function setFilters() {
    const list = [{ key: 'all', name: 'Все' }, ...categories];
    if (catalogCategory === homeAndCare.key) list.push(homeAndCare);
    const filters = byId('category-filters');
    const active = document.activeElement?.dataset.filter;
    filters.innerHTML = list.map(({ key, name }) => `<button type="button" class="filter-button" data-filter="${escape(key)}" aria-pressed="${key === catalogCategory}">${escape(name)}</button>`).join('');
    if (active) [...filters.children].find(button => button.dataset.filter === active)?.focus();
  }

  function renderCatalog() {
    const shown = products.filter(product => categoryMatch(product, catalogCategory) && matchesQuery(product, catalogQuery));
    if (sorting.value !== 'default') shown.sort((a,b) => {
      if (!knownPrice(a) || !knownPrice(b)) return Number(knownPrice(b)) - Number(knownPrice(a));
      return (sorting.value === 'asc' ? 1 : -1) * (a.price - b.price);
    });
    byId('catalog-count').textContent = `${shown.length} из ${products.length}`;
    grid.dataset.count = String(shown.length);
    grid.innerHTML = shown.length ? shown.map(productCard).join('') : `
      <div class="empty-state">
        ${icon('search')}<h3>Товары не найдены</h3><p>Попробуйте другое название или сбросьте фильтры.</p>
        <button type="button" class="button button-outline" data-reset-catalog>Сбросить фильтры</button>
      </div>`;

    syncControls();
  }

  function selectCategory(key, resetSearch = false) {
    catalogCategory = key;
    if (resetSearch) {
      catalogQuery = '';
      catalogSearch.value = '';
    }
    setFilters();
    renderCatalog();
  }

  function setScene(key) {
    if (!scenes[key] || key === scene) return;
    scene = key;
    const entry = scenes[key];
    const image = byId('showcase-image');
    image.src = entry.image;
    image.parentElement.dataset.scene = key;
    image.classList.remove('scene-change');
    void image.offsetWidth;
    image.classList.add('scene-change');
    const link = byId('scene-link');
    const [heading, accent, description] = {
      glasses: ['Смарт-очки','с камерой','Снимайте видео от первого лица в Full HD и заряжайте очки в кейсе.'],
      watches: ['Смарт-часы','на каждый день','Сравните круглый корпус Tactix 8 и крупный дисплей Watch Ultra 3.'],
      home: ['Для дома','и ухода','Выберите беспроводной пылесос для уборки или фен для укладки.']
    }[key];
    byId('hero-title').innerHTML = heading + '<br><span>' + accent + '</span>';
    byId('scene-description').textContent = description;
    delete link.dataset.product;
    delete link.dataset.category;
    if (key === 'glasses') link.dataset.product = 'glasses';
    else link.dataset.category = entry.category;
    link.textContent = entry.cta;
    document.querySelectorAll('[data-scene-choice]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.sceneChoice === key));
    });
  }

  function syncControls() {
    const count = [...cart.values()].reduce((sum, quantity) => sum + quantity, 0);
    document.querySelectorAll('[data-cart-count]').forEach(label => { label.textContent = count; });
    document.querySelectorAll('[data-favorites-count]').forEach(label => {
      label.textContent = favorites.size;
      label.hidden = !favorites.size;
    });
    document.querySelectorAll('[data-favorite]').forEach(button => {
      const selected = favorites.has(button.dataset.favorite);
      button.setAttribute('aria-pressed', String(selected));
      button.firstElementChild.className = selected ? 'icon i-heart-fill' : 'icon i-heart';
    });
    document.querySelectorAll('[data-compare]').forEach(button => {
      button.setAttribute('aria-pressed', String(compare.has(button.dataset.compare)));
    });
    document.querySelectorAll('[data-add]').forEach(button => {
      const quantity = cart.get(button.dataset.add) || 0;
      button.lastElementChild.textContent = quantity ? `В корзине · ${quantity}` : 'В корзину';
      button.classList.toggle('in-cart', quantity > 0);
    });
    byId('compare-bar').hidden = !compare.size;
    byId('compare-status').textContent = compare.size === 2 ? 'Две модели выбраны' : 'Выберите ещё одни часы';
    byId('compare-open').disabled = compare.size < 2;
  }

  function setQuantity(id, amount) {
    if (!productById.has(id)) return;
    if (amount > 0) cart.set(id, Math.min(amount, 99));
    else cart.delete(id);
    save(storage.cart, Object.fromEntries(cart));
    syncControls();
  }

  function toggleFavorite(id) {
    if (!productById.has(id)) return;
    if (favorites.delete(id)) {
      notify('Товар убран из избранного');
    } else {
      favorites.add(id);
      notify('Товар в избранном');
    }
    save(storage.favorites, [...favorites]);
    if (view?.name === 'favorites') refreshPanel();
    else syncControls();
  }

  function toggleCompare(id) {
    const product = productById.get(id);
    if (!product || !compareEligible(product)) return;
    if (!compare.delete(id)) {
      if (compare.size === 2) {
        notify('Для сравнения выбраны две модели');
        return;
      }
      compare.add(id);
    }
    syncControls();
  }

  function selectedProducts() {
    return [...cart].map(([id, quantity]) => ({ product: productById.get(id), quantity }));
  }

  function contactLink(channel, message = '') {
    const encoded = encodeURIComponent(message);
    if (channel === 'whatsapp' && /^\d{7,15}$/.test(contacts.whatsapp || '')) {
      return `https://wa.me/${contacts.whatsapp}${message ? '?text=' + encoded : ''}`;
    }
    if (channel === 'telegram' && /^[a-zA-Z0-9_]{5,}$/.test(contacts.telegram || '')) {
      return `https://t.me/${contacts.telegram}${message ? '?text=' + encoded : ''}`;
    }
    if (channel === 'email' && /^[^\s@<>]+@[^\s@<>]+$/.test(contacts.email || '')) return 'mailto:' + contacts.email;
    return '';
  }

  function contactButton(channel, label, message, style = 'outline') {
    const link = contactLink(channel, message);
    return link ? `<a class="button button-${style}" href="${escape(link)}" target="_blank" rel="noopener noreferrer">${escape(label)}</a>` : '';
  }

  function shortRows(items) {
    return items.map(product => `<button type="button" data-product="${escape(product.id)}" class="short-row">
      ${media(product, 'mini')}<span><strong>${escape(product.title)}</strong><small>${escape(priceLabel(product))}</small></span>
    </button>`).join('');
  }

  function emptyState(iconName, title, description) {
    return `<div class="empty-state">${icon(iconName)}
      <h3>${escape(title)}</h3><p>${escape(description)}</p>
      <button type="button" class="button button-accent" data-go-catalog>В каталог</button>
    </div>`;
  }

  function panelTitle(state) {
    if (state.name === 'product') return 'О товаре';
    if (state.name === 'zoom') return 'Фото товара';
    if (state.name === 'search') return 'Поиск по магазину';
    if (state.name === 'favorites') return 'Избранное';
    if (state.name === 'compare') return 'Сравнение часов';
    if (state.name === 'picker') return 'Подбор техники';
    if (state.name === 'request') return state.prepared ? 'Запрос готов' : 'Оформление запроса';
    return 'Корзина';
  }

  function openPanel(state) {
    if (!dialog.open) dialogOpener = document.activeElement;
    view = state;
    refreshPanel(false);
    if (!dialog.open) {
      dialog.showModal();
      document.body.classList.add('dialog-open');
    }
    (dialogContent.querySelector('[data-initial-focus]') || dialogTitle).focus({ preventScroll: true });
  }

  function refreshPanel(keepFocus = true) {
    if (!view) return;
    const focusKey = keepFocus ? document.activeElement?.dataset.focusKey : null;
    const top = dialogContent.scrollTop;
    const layouts = { cart: 'drawer', favorites: 'drawer', request: 'drawer', product: 'wide', compare: 'wide', zoom: 'wide' };
    dialog.dataset.layout = layouts[view.name] || 'center';
    dialogTitle.textContent = panelTitle(view);
    dialogContent.innerHTML = panelMarkup();
    if (view.name === 'product') updateGallery();
    syncControls();
    dialogContent.scrollTop = keepFocus ? top : 0;
    if (!keepFocus) return;
    const focusTarget = focusKey && [...dialogContent.querySelectorAll('[data-focus-key]')].find(button => button.dataset.focusKey === focusKey);
    (focusTarget && !focusTarget.disabled ? focusTarget : dialogTitle).focus({ preventScroll: true });
  }

  function panelMarkup() {
    switch (view.name) {
      case 'product': return productDetails(productById.get(view.id));
      case 'zoom': return zoomMarkup(productById.get(view.id));
      case 'search': return searchMarkup();
      case 'favorites': return favoritesMarkup();
      case 'compare': return compareMarkup();
      case 'picker': return pickerMarkup();
      case 'request': return requestMarkup();
      default: return cartMarkup();
    }
  }

  function backButton(label) {
    return `<button type="button" class="text-button back-button" data-back>${label}</button>`;
  }

  function productDetails(product) {
    if (!product) return emptyState('image', 'Товар отсутствует', 'Выберите другую модель из каталога.');

    const specRows = getSpecs(product).map(([label, value]) => label
      ? `<div><dt>${escape(label)}</dt><dd>${escape(value)}</dd></div>`
      : `<div><dd>${escape(value)}</dd></div>`).join('');
    const message = `Здравствуйте! Интересует товар Life.Balance: ${product.title}. Подскажите актуальные цену, наличие и доставку.`;
    return `
      ${view.back ? backButton('Назад') : ''}
      <div class="detail-layout">
        <div id="detail-gallery" class="detail-gallery"></div>
        <div class="detail-copy">
          <div class="product-category"><span>${escape(product.category)}</span><span>${escape(product.tag)}</span></div>
          <h3>${escape(product.title)}</h3>
          <p>${escape(product.subtitle)}</p>
          <dl class="spec-table">${specRows}</dl>
          <div class="detail-purchase">
            <span class="price">${escape(priceLabel(product))}</span>
            <div class="detail-actions">${buyButton(product, true)}${favoriteButton(product)}${compareButton(product)}</div>
          </div>
          <div class="detail-contact">${contactButton('whatsapp', 'Спросить в WhatsApp', message)}${contactButton('telegram', 'Telegram', message)}</div>
          ${product.tag ? '<p class="small">Товар — аналог, не оригинальная продукция бренда. Характеристики, изготовителя и комплектацию на изображениях уточняйте перед заказом.</p>' : ''}
        </div>
      </div>`;
  }

  function updateGallery() {
    const gallery = byId('detail-gallery');
    const product = productById.get(view?.id);
    if (!gallery || !product) return;
    const photos = photoResults.get(product.id) || [];
    if (!photos.length) {
      gallery.innerHTML = `${media(product, 'detail')}<p class="gallery-note">${photoResults.has(product.id) ? 'Фотографии товара можно запросить у магазина.' : 'Загружаем фотографии товара…'}</p>`;
      return;
    }
    const current = view.photoIndex = Math.min(view.photoIndex || 0, photos.length - 1);
    gallery.innerHTML = `
      <button type="button" class="gallery-main" data-zoom aria-label="Увеличить фото ${current + 1}">
        <img src="${escape(photos[current])}" alt="${escape(product.title)}, фото ${current + 1}">
        <span class="zoom-badge">${icon('zoom')}</span>
      </button>
      ${photos.length > 1 ? `<div class="thumbnails" role="group" aria-label="Фотографии товара">
        ${photos.map((path, index) => `<button type="button" data-photo-index="${index}" aria-label="Фото ${index + 1}" aria-pressed="${index === current}"><img src="${escape(path)}" alt=""></button>`).join('')}
      </div>` : ''}`;
  }

  function zoomMarkup(product) {
    const photo = photoResults.get(product?.id)?.[view.photoIndex || 0];
    return `${backButton('К товару')}${photo ? `<img class="zoomed-photo" src="${escape(photo)}" alt="${escape(product.title)}">` : ''}`;
  }

  function searchMarkup() {
    return `<label class="search-field">
      ${icon('search')}<input type="search" id="dialog-search" aria-label="Название, категория или характеристика" placeholder="Название, категория или характеристика" value="${escape(view.query || '')}" data-initial-focus>
    </label><div id="search-results" class="search-results">${searchResults(view.query || '')}</div>`;
  }

  function searchResults(query) {
    if (!query.trim()) return `<div class="search-suggestions">${categories.map(({ key, name }) => `<button type="button" class="button button-outline" data-go-catalog="${escape(key)}">${escape(name)}</button>`).join('')}</div>`;
    const found = products.filter(product => matchesQuery(product, query.trim()));
    return found.length ? shortRows(found) : '<p class="search-empty" role="status">Ничего не нашли. Попробуйте другой запрос.</p>';
  }

  function favoritesMarkup() {
    if (!favorites.size) return emptyState('heart', 'Пока пусто', 'Нажмите на сердечко в карточке, чтобы сохранить товар.');
    return `<div class="saved-items">${[...favorites].map(id => {
      const product = productById.get(id);
      return `<div class="saved-row">${shortRows([product])}<button type="button" class="icon-button" data-favorite="${escape(id)}" data-focus-key="favorite-${escape(id)}" aria-label="Убрать из избранного: ${escape(product.title)}" aria-pressed="true">${icon('heart-fill')}</button></div>`;
    }).join('')}</div><button class="button button-outline" type="button" data-go-catalog>Продолжить просмотр</button>`;
  }

  function cartTotals(items) {
    const priced = items.filter(({ product }) => knownPrice(product));
    if (!priced.length) return { label: 'Стоимость товаров', value: 'По запросу' };
    const total = priced.reduce((sum, { product, quantity }) => sum + product.price * quantity, 0);
    return {
      label: priced.length === items.length ? 'Стоимость товаров' : 'Товары с указанной ценой',
      value: money.format(total)
    };
  }

  function cartMarkup() {
    const items = selectedProducts();
    if (!items.length) return emptyState('bag', 'Корзина пуста', 'Добавьте товары, чтобы уточнить наличие и доставку одним сообщением.');
    const totals = cartTotals(items);
    return `
      <div class="cart-items">${items.map(({ product, quantity }) => {
        const id = escape(product.id);
        return `<div class="cart-row">
          ${media(product, 'mini')}
          <div>
            <button type="button" class="text-button cart-product-name" data-product="${id}">${escape(product.title)}</button>
            <p class="small">${escape(priceLabel(product))}</p>
            <div class="quantity" aria-label="Количество">
              <button type="button" data-quantity="-1" data-item="${id}" data-focus-key="dec-${id}" aria-label="Уменьшить количество: ${escape(product.title)}"${quantity === 1 ? ' disabled' : ''}>${icon('minus')}</button>
              <span>${quantity}</span>
              <button type="button" data-quantity="1" data-item="${id}" data-focus-key="inc-${id}" aria-label="Увеличить количество: ${escape(product.title)}"${quantity === 99 ? ' disabled' : ''}>${icon('plus')}</button>
            </div>
          </div>
          <button type="button" class="icon-button remove-item" data-remove="${id}" aria-label="Убрать из корзины: ${escape(product.title)}">${icon('trash')}</button>
        </div>`;
      }).join('')}</div>
      <div class="cart-summary">
        <div><span>${totals.label}</span><strong>${escape(totals.value)}</strong></div>
        <p class="small">Стоимость доставки менеджер уточнит по вашему городу.</p>
        <button type="button" class="button button-accent" data-start-order>Оформить заказ</button>
        <button type="button" class="button button-outline" data-panel="request">Уточнить в чате</button>
        <span class="small" role="alert" id="order-error"></span>
      </div>`;
  }

  function requestMarkup() {
    const items = selectedProducts();
    if (!items.length) return emptyState('bag', 'Корзина пуста', 'Добавьте товар перед оформлением запроса.');
    if (view.prepared) {
      const message = requestMessage(items);
      return `${backButton('Изменить данные')}
        <p>Откроется черновик сообщения. Проверьте текст и отправьте его менеджеру.</p>
        <label class="field">Сообщение<textarea id="request-text" rows="7" readonly>${escape(message)}</textarea></label>
        <div class="order-actions">
          ${contactButton('whatsapp', 'Открыть WhatsApp', message, 'accent')}
          ${contactButton('telegram', 'Открыть Telegram', message)}
          <button type="button" class="button button-outline" data-copy-request>${icon('clipboard')}Скопировать текст</button>
        </div>`;
    }
    return `${backButton('К корзине')}
      <p>Укажите город, чтобы менеджер мог рассчитать доставку СДЭК.</p>
      <form id="request-form" class="request-form">
        <label class="field">Город доставки<input name="city" required maxlength="80" placeholder="Например, Краснодар" value="${escape(checkoutDraft.city)}" data-initial-focus></label>
        <label class="field">Комментарий <span class="small">(необязательно)</span><textarea name="comment" maxlength="240" rows="3" placeholder="Вопрос о товаре или доставке">${escape(checkoutDraft.comment)}</textarea></label>
        <button type="submit" class="button button-accent">Подготовить сообщение</button>
      </form>`;
  }

  function requestMessage(items) {
    const lines = items.map(({ product, quantity }) => `• ${product.title} × ${quantity} — ${knownPrice(product) ? money.format(product.price * quantity) : priceLabel(product)}`);
    if (items.every(({product}) => knownPrice(product))) lines.push('Итого без доставки: ' + cartTotals(items).value);
    const parts = ['Здравствуйте! Хочу уточнить заказ в Life.Balance:', ...lines, '', `Город доставки: ${checkoutDraft.city}.`, 'Подскажите наличие, итоговую стоимость и условия доставки СДЭК.'];
    if (checkoutDraft.comment) parts.push(`Комментарий: ${checkoutDraft.comment}`);
    return parts.join('\n');
  }

  async function copyRequest() {
    const field = byId('request-text');
    if (!field) return;
    try {
      await navigator.clipboard.writeText(field.value);
      notify('Сообщение скопировано');
    } catch {
      field.select();
      try {
        if (document.execCommand('copy')) {
          notify('Сообщение скопировано');
          return;
        }
      } catch {
        // The selected text remains ready for manual copying.
      }
      notify('Текст выделен. Скопируйте его вручную.');
    }
  }

  function compareMarkup() {
    const items = [...compare].map(id => productById.get(id));
    if (items.length < 2) return emptyState('compare', 'Выберите две модели', 'Нажмите «Сравнить» на карточках смарт-часов.');
    const details = items.map(product => new Map(getSpecs(product).filter(([name]) => name)));
    const fields = [...new Set(details.flatMap(specs => [...specs.keys()]))];
    return `<div class="comparison-scroll" tabindex="0" role="region" aria-label="Таблица характеристик">
      <table class="comparison-table">
        <thead><tr>
          <th scope="col">Характеристика</th>${items.map(product => `<th scope="col"><button type="button" class="comparison-model" data-product="${escape(product.id)}">${media(product, 'mini')}<span>${escape(product.title)}</span></button></th>`).join('')}
        </tr></thead>
        <tbody>
          ${fields.map(name => `<tr><th scope="row">${escape(name)}</th>${details.map(specs => `<td>${escape(specs.get(name) || '—')}</td>`).join('')}</tr>`).join('')}
          <tr><th scope="row">Цена</th>${items.map(product => `<td>${escape(priceLabel(product))}</td>`).join('')}</tr>
        </tbody>
      </table>
    </div><p class="small">Прочерк означает, что характеристику нужно уточнить у магазина.</p>`;
  }

  const pickerOptions = [
    { key: 'watches', icon: 'watch', title: 'Носить каждый день', description: 'Смарт-часы двух форматов' },
    { key: 'glasses', icon: 'camera', title: 'Снимать от первого лица', description: 'Смарт-очки с камерой' },
    { key: 'care', icon: 'stars', title: 'Укладывать волосы', description: 'Фен с комплектом насадок' },
    { key: 'home', icon: 'house', title: 'Убирать дома', description: 'Беспроводной пылесос' }
  ];
  const watchChoices = products.filter(product => product.category === 'Смарт-часы');


  function pickerMarkup() {
    if (view.key && !view.result) {
      const choices = watchChoices.map(product => {
        const summary = getSpecs(product).slice(0, 2).map(([, value]) => value).join(' · ');
        return `<button type="button" class="picker-option" data-pick-model="${escape(product.id)}">
          <span><strong>${escape(product.title)}</strong><small>${escape(summary)}</small></span>
        </button>`;
      }).join('');
      return `${backButton('К задачам')}<h3 class="picker-question">Какой формат часов вам подходит?</h3>
        <div class="picker-grid">${choices}</div>
        <button type="button" class="button button-outline" data-compare-watches>${icon('compare')}Сравнить две модели</button>`;
    }
    if (view.result) {
      const visible = products.filter(product => product.id === view.result || categoryMatch(product, view.result));
      return `${backButton('Изменить выбор')}
        <h3 class="picker-question">Подходящие модели</h3>
        <div class="picker-results">${visible.length ? shortRows(visible) : '<p>В этой категории сейчас нет моделей.</p>'}</div>
        <button type="button" class="button button-outline" data-go-catalog>Весь каталог</button>`;
    }
    return `<h3 class="picker-question">Для чего вам нужна техника?</h3>
      <div class="picker-grid">${pickerOptions.filter(option => categories.some(category => category.key === option.key)).map(option => `
        <button type="button" class="picker-option" data-pick="${option.key}">
          <span class="picker-icon">${icon(option.icon)}</span>
          <span><strong>${option.title}</strong><small>${option.description}</small></span>
        </button>`).join('')}</div>`;
  }

  function catalogFromPanel(category) {
    selectCategory(category || 'all', true);
    dialogOpener = null;
    dialog.close();
    const heading = byId('catalog-title');
    heading.setAttribute('tabindex', '-1');
    heading.focus({ preventScroll: true });
    byId('catalog').scrollIntoView();
  }

  document.addEventListener('click', event => {
    const button = event.target.closest('button, a');
    if (!button) return;
    const data = button.dataset;
    if ('startOrder' in data) {
      button.disabled=true;
      button.textContent='Создаём заказ…';
      fetch('/api/orders',{method:'POST',headers:{'Content-Type':'application/json','X-LB':'1'},
        body:JSON.stringify(selectedProducts().map(({product,quantity})=>({id:product.id,quantity})))})
        .then(async r=>{
          const order=await r.json();
          if(!r.ok)throw Error(order.error);
          const key=order.id+'.'+order.token;
          try{localStorage.setItem('lb-key-'+order.id,key)}catch{}
          location.assign('/pay#'+key);
        }).catch(err=>{
          button.disabled=false;
          button.textContent='Оформить заказ';
          const label=byId('order-error');
          if(label)label.textContent=err.message.startsWith('Слишком')?err.message:'Не удалось создать заказ. Попробуйте ещё раз или напишите менеджеру.';
        });
      return;
    }
    if (data.sceneChoice) {
      setScene(data.sceneChoice);
    } else if (data.category || 'catalogHome' in data) {
      selectCategory(data.category || 'all', true);
      if (data.category) byId('catalog').scrollIntoView();
    } else if (data.filter || 'resetCatalog' in data) {
      selectCategory(data.filter || 'all', 'resetCatalog' in data);
    } else if (data.panel) {
      openPanel({ name: data.panel, back: data.panel === 'request' ? { name: 'cart' } : null });
    } else if (data.product && productById.has(data.product)) {
      openPanel({ name: 'product', id: data.product, photoIndex: 0, back: dialog.open ? view : null });
    } else if (data.favorite) {
      toggleFavorite(data.favorite);
    } else if (data.compare) {
      toggleCompare(data.compare);
    } else if ('compareWatches' in data) {
      const watches = products.filter(compareEligible).slice(0, 2);
      compare.clear();
      watches.forEach(product => compare.add(product.id));
      openPanel({ name: 'compare', back: dialog.open ? view : null });
    } else if ('compareClear' in data) {
      compare.clear();
      syncControls();
    } else if (data.add) {
      if (cart.has(data.add)) {
        openPanel({ name: 'cart' });
      } else {
        setQuantity(data.add, 1);
        notify('Товар добавлен в корзину');
      }
    } else if (data.quantity) {
      setQuantity(data.item, (cart.get(data.item) || 1) + Number(data.quantity));
      refreshPanel();
    } else if (data.remove) {
      setQuantity(data.remove, 0);
      refreshPanel();
    } else if ('goCatalog' in data) {
      catalogFromPanel(data.goCatalog);
    } else if ('photoIndex' in data && view?.name === 'product') {
      view.photoIndex = Number(data.photoIndex);
      updateGallery();
      [...dialogContent.querySelectorAll('[data-photo-index]')].find(item => item.dataset.photoIndex === data.photoIndex)?.focus();
    } else if ('zoom' in data && view?.name === 'product') {
      openPanel({ name: 'zoom', id: view.id, photoIndex: view.photoIndex, back: view });
    } else if ('back' in data && view?.back) {
      openPanel(view.back);
    } else if (data.pick) {
      const next = data.pick === 'watches' && watchChoices.length > 1
        ? { key: data.pick }
        : { result: data.pick };
      openPanel({ name: 'picker', ...next, back: view });
    } else if (data.pickModel) {
      openPanel({ name: 'picker', result: data.pickModel, back: view });
    } else if ('copyRequest' in data) {
      copyRequest();
    }
  });

  dialog.addEventListener('close', () => {
    document.body.classList.remove('dialog-open');
    byId('dialog-toast').classList.remove('visible');
    view = null;
    checkoutDraft = { city: '', comment: '' };
    if (dialogOpener?.isConnected) dialogOpener.focus({ preventScroll: true });
    dialogOpener = null;
  });

  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });

  catalogSearch.addEventListener('input', () => {
    catalogQuery = catalogSearch.value;
    renderCatalog();
  });

  dialogContent.addEventListener('input', event => {
    if (event.target.id === 'dialog-search' && view?.name === 'search') {
      view.query = event.target.value;
      byId('search-results').innerHTML = searchResults(view.query);
    }
    if (event.target.name === 'city') {
      event.target.setCustomValidity('');
      checkoutDraft.city = event.target.value;
    }
    if (event.target.name === 'comment') checkoutDraft.comment = event.target.value;
  });

  dialogContent.addEventListener('submit', event => {
    if (event.target.id !== 'request-form') return;
    event.preventDefault();
    const city = event.target.elements.city;
    if (!city.value.trim()) {
      city.setCustomValidity('Укажите город доставки.');
      city.reportValidity();
      return;
    }
    checkoutDraft.city = city.value.trim();
    checkoutDraft.comment = event.target.elements.comment.value.trim();
    openPanel({ name: 'request', prepared: true, back: view });
  });

  window.addEventListener('storage', event => {
    if (event.key === storage.cart || event.key === storage.legacyCart || event.key === null) cart = readCart();
    if (event.key === storage.favorites || event.key === null) favorites = readFavorites();
    if (dialog.open && ['cart', 'request', 'favorites'].includes(view?.name)) refreshPanel();
    else syncControls();
  });

  document.querySelectorAll('[data-contact]').forEach(link => {
    const destination = contactLink(link.dataset.contact);
    if (destination) link.href = destination;
    if (destination && link.dataset.contact === 'email') link.textContent = contacts.email;
  });

  let swipeStart;
  function turnPhoto(step) {
    const count = photoResults.get(view?.id)?.length;
    if (!count || view.name !== 'product') return;
    view.photoIndex = (view.photoIndex + step + count) % count;
    updateGallery();
    dialogContent.querySelector('[aria-pressed="true"][data-photo-index]')?.focus({preventScroll:true});
  }
  dialog.addEventListener('keydown', e => {
    if (view?.name === 'product' && ['ArrowLeft','ArrowRight'].includes(e.key)) {
      e.preventDefault();
      turnPhoto(e.key === 'ArrowLeft' ? -1 : 1);
    }
  });
  dialog.addEventListener('touchstart', e => {
    swipeStart = e.target.closest('.gallery-main') && e.touches.length === 1 ? e.touches[0] : null;
  }, {passive:true});
  dialog.addEventListener('touchend', e => {
    if (!swipeStart) return;
    const dx = e.changedTouches[0].clientX - swipeStart.clientX;
    const dy = e.changedTouches[0].clientY - swipeStart.clientY;
    swipeStart = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)*1.5) turnPhoto(dx < 0 ? 1 : -1);
  }, {passive:true});
  setFilters();
  renderCatalog();
})();
