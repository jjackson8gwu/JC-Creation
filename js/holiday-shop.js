(() => {
  'use strict';
  const { catalog, characters, variants, quote } = globalThis.JCCHoliday;
  const $ = id => document.getElementById(id);
  const storeKey = 'jcc-holiday-cart-v1';
  const requestKey = 'jcc-holiday-request-v1';
  const cart = cachedItems();
  let active;
  let available = false;
  let busy = false, shippingAvailable = false, deliveryMethod = 'pickup', deliveryQuote = null, shippingBusy = false;
  let quoteSequence = 0;
  const shippingForm = $('holiday-shipping-form');
  const shippingStatus = $('holiday-shipping-status');
  const shippingRadio = document.querySelector('[name="holiday-delivery"][value="shipping"]');
  const returned = new URLSearchParams(location.search).get('holiday_payment');
  const returnedFromStripe = returned === 'returned';
  const money = cents => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
  function node(tag, text, cls) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }
  function button(text, onClick, cls) {
    const b = node('button', text, cls);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }
  function cachedItems() {
    try {
      const data = JSON.parse(localStorage.getItem(storeKey) || '[]');
      return data.length ? quote(data).items : [];
    } catch { return []; }
  }
  function orderPayload(items) {
    return items.map(({ id, quantity, customization }) => ({ id, quantity, customization }));
  }
  function forgetQuote() {
    ++quoteSequence;
    deliveryQuote = null;
    shippingBusy = false;
    shippingStatus.textContent = '';
  }
  function saveCart() {
    forgetQuote();
    try { localStorage.setItem(storeKey, JSON.stringify(cart)); sessionStorage.removeItem(requestKey); } catch {}
    renderCart();
  }
  function catalogCard(product) {
    const article = node('article', '', 'product holiday-product');
    const image = node('div', 'Photo pending', 'product-image photo-pending');
    image.dataset.holidayPhoto = product.id;
    article.append(image);
    article.append(node('h3', product.name), node('p', money(product.cents), 'price'),
      button('Personalize', () => openProduct(product), 'add-to-cart-btn'));
    return article;
  }
  function field(parent, labelText, name, choices, max = 64) {
    const label = node('label', labelText);
    const control = node(choices ? 'select' : 'input');
    control.name = name; control.required = true;
    if (choices) {
      const blank = node('option', 'Choose…'); blank.value = '';
      control.append(blank);
      for (const choice of choices) {
        const [value, title] = Array.isArray(choice) ? choice : [choice, choice];
        const option = node('option', title); option.value = value;
        control.append(option);
      }
    } else { control.type = 'text'; control.maxLength = max; }
    label.append(control); parent.append(label); return control;
  }
  function repeater(parent, limit, withCharacter) {
    const group = node('div');
    const actions = node('div', '', 'row-actions');
    const rowName = withCharacter ? 'character' : 'name';
    const add = button('Add ' + rowName, () => append());
    const labels = () => {
      const count = group.children.length;
      [...group.children].forEach((row, index) => {
        row.querySelector('legend').textContent = (withCharacter ? 'Position ' : 'Name ') + (index + 1);
        const [up, down, remove] = row.querySelectorAll('button');
        if (up) up.disabled = index === 0;
        if (down) down.disabled = index === count - 1;
        if (remove) remove.disabled = count < 2;
      });
      add.disabled = count >= limit;
    };
    function append(focus = true) {
      if (group.children.length >= limit) return;
      const row = node('fieldset');
      row.append(node('legend'));
      const input = field(row, 'Name as it should print', 'rowName');
      if (withCharacter) field(row, 'Character', 'character', characters);
      const rowActions = node('div', '', 'row-actions');
      rowActions.append(
        button('Move up', () => { if (row.previousElementSibling) group.insertBefore(row, row.previousElementSibling); labels(); }, 'secondary'),
        button('Move down', () => { if (row.nextElementSibling) group.insertBefore(row.nextElementSibling, row); labels(); }, 'secondary'),
        button('Remove ' + rowName, () => {
          if (group.children.length < 2) return;
          row.remove(); labels(); add.focus();
        }, 'secondary'));
      row.append(rowActions); group.append(row); labels();
      if (focus) input.focus();
    }
    actions.append(add); parent.append(group, actions); append(false);
  }
  function openProduct(product) {
    active = product;
    $('personalize-title').textContent = product.name;
    $('holiday-quantity').value = '1';
    $('form-error').textContent = '';
    const area = $('personalize-fields');
    area.replaceChildren();
    if (product.type === 'name' || product.type === 'variant') {
      field(area, 'Name as it should print', 'name');
      if (product.type === 'variant') field(area, 'Style', 'variant', variants);
    } else if (product.type === 'sign') {
      field(area, 'Text at the top', 'heading', null, 100);
      area.append(node('p', 'Add each name and choose its character, in the order you want them printed from left to right.', 'help'));
      repeater(area, 300, true);
    } else {
      if (product.type === 'scrabble') {
        const heading = field(area, 'Heading', 'headingStyle', [['family', 'Family name or custom text'], ['christmas', 'Merry Christmas']]);
        const wrap = node('div');
        const name = field(wrap, 'Family name or custom text', 'heading');
        area.append(wrap);
        const refresh = () => { wrap.hidden = heading.value !== 'family'; name.disabled = wrap.hidden; };
        heading.addEventListener('change', refresh); refresh();
      }
      area.append(node('p', 'Enter up to nine names.', 'help'));
      repeater(area, 9, false);
    }
    $('personalize').showModal();
  }
  function renderCart() {
    const list = $('cart-lines');
    list.replaceChildren();
    let result;
    try { result = cart.length ? quote(cart) : { items: [], subtotal: 0, ornaments: 0 }; }
    catch { result = { items: [], subtotal: 0, ornaments: 0 }; }
    const itemCount = result.items.reduce((n, item) => n + item.quantity, 0);
    for (const id of ['cart-count', 'holiday-menu-cart-count']) {
      if ($(id)) $(id).textContent = itemCount;
    }
    $('cart-total').textContent = money(result.subtotal);
    $('cart-message').textContent = !result.items.length ? 'Your holiday cart is empty.' : result.bulk
      ? 'Bulk price applied: $2 each on all ornaments.'
      : 'Mix and match ' + (20 - result.ornaments) + ' more ornament' + (result.ornaments === 19 ? '' : 's') + ' to unlock $2 each.';
    result.items.forEach((item, index) => {
      const li = node('li');
      li.append(node('strong', item.name + ' · ' + item.quantity + ' × ' + money(item.cents)),
        node('p', item.notes),
        button('Remove', () => { cart.splice(index, 1); saveCart(); }, 'secondary'));
      list.append(li);
    });
    const shipping = deliveryMethod === 'shipping';
    const shippingReady = Boolean(shipping && deliveryQuote && deliveryQuote.signature === JSON.stringify(orderPayload(result.items)));
    shippingForm.hidden = !shipping;
    $('pickup-details').hidden = shipping;
    const deliveryTotal = $('holiday-delivery-total');
    deliveryTotal.hidden = !shippingReady;
    if (shippingReady) deliveryTotal.textContent = 'Items + USPS shipping, before tax: ' + money(result.subtotal + deliveryQuote.shippingCents);
    $('holiday-shipping-quote').disabled = !available || !shippingAvailable || !result.items.length || busy || shippingBusy;
    $('pay').disabled = busy || returnedFromStripe || !available || !result.items.length || shipping && !shippingReady;
  }
  $('cancel-personalize').addEventListener('click', () => $('personalize').close());
  $('personalize-form').addEventListener('submit', event => {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const names = f.getAll('rowName');
    const personalization = { name: f.get('name'), variant: f.get('variant'), names,
      headingStyle: f.get('headingStyle'), heading: f.get('heading'),
      members: names.map((name, i) => ({ name, character: f.getAll('character')[i] })) };
    try {
      const item = { id: active.id, quantity: Number(f.get('quantity')), customization: personalization };
      const result = quote([...cart, item]);
      cart.splice(0, cart.length, ...result.items);
      saveCart(); $('personalize').close();
    } catch (error) { $('form-error').textContent = error.message; }
  });
  const endpoint = '/.netlify/functions/holiday-checkout';
  const status = $('checkout-status');
  let shipFieldsChanged = false;
  shippingForm.addEventListener('input', () => { shipFieldsChanged = true; });
  shippingForm.addEventListener('submit', event => event.preventDefault());
  for (const control of document.querySelectorAll('[name="holiday-delivery"]')) {
    control.addEventListener('change', () => {
      if (!control.checked) return;
      deliveryMethod = control.value;
      forgetQuote();
      status.textContent = '';
      renderCart();
    });
  }
  $('holiday-shipping-quote').addEventListener('click', async () => {
    if (shippingBusy || busy || !shippingAvailable || deliveryMethod !== 'shipping' || !cart.length) return;
    forgetQuote();
    const revision = quoteSequence;
    const local = quote(cart);
    const items = orderPayload(local.items);
    shippingBusy = true;
    shippingStatus.textContent = 'Checking shipping…';
    renderCart();
    try {
      const reply = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'quote', fulfillment: 'shipping', items }) });
      const result = await reply.json();
      if (revision !== quoteSequence) return;
      if (!reply.ok) throw new Error(result.error || 'Shipping could not be calculated.');
      if (result.method !== 'shipping' || result.subtotal !== local.subtotal ||
          !Number.isInteger(result.shippingCents) || result.shippingCents <= 0 ||
          result.total !== local.subtotal + result.shippingCents) throw new Error('Check your cart and calculate shipping again.');
      deliveryQuote = { signature: JSON.stringify(items), shippingCents: result.shippingCents };
      shippingStatus.textContent = 'Standard USPS shipping: ' + money(result.shippingCents);
    } catch (error) {
      if (revision === quoteSequence) shippingStatus.textContent = error.message;
    } finally {
      if (revision === quoteSequence) { shippingBusy = false; renderCart(); }
    }
  });
  if (returnedFromStripe) {
    const restart = button('Start a new cart', () => {
      cart.splice(0); saveCart();
      location.replace(location.pathname);
    }, 'secondary');
    $('pay').after(restart);
  }
  if (!globalThis.JCCHolidayOffline) fetch(endpoint).then(response => response.json()).then(result => {
    available = result.available === true;
    $('holiday-mode').hidden = available;
    if (result.photoBase) {
      for (const placeholder of document.querySelectorAll('[data-holiday-photo]')) {
        const id = placeholder.dataset.holidayPhoto;
        if (!Object.hasOwn(catalog, id)) continue;
        const img = node('img', '', 'product-image');
        img.alt = catalog[id].name;
        img.loading = 'lazy';
        img.referrerPolicy = 'no-referrer';
        img.addEventListener('error', () => img.replaceWith(placeholder), { once: true });
        img.src = new URL(id.slice('holiday-'.length) + '.jpg', result.photoBase).href;
        placeholder.replaceWith(img);
      }
    }
    shippingAvailable = available && result.shippingAvailable === true;
    shippingRadio.disabled = !shippingAvailable;
    $('ship-availability').hidden = shippingAvailable;
    status.textContent = returned === 'returned' ? 'Returned from Stripe. Check your payment confirmation before placing another order.'
      : returned === 'canceled' ? 'Checkout canceled. Your cart is still here.'
      : available ? '' : 'Card checkout is currently unavailable.';
    renderCart();
  }).catch(() => { status.textContent = 'Card checkout is currently unavailable.'; });
  else status.textContent = 'You can try personalization and pricing in this offline copy. Payments are disabled.';
  $('pay').addEventListener('click', async () => {
    if (busy || returnedFromStripe || !available) return;
    const method = deliveryMethod;
    const selectedQuote = deliveryQuote;
    if (method === 'shipping' && (!selectedQuote || !shippingForm.reportValidity())) return;
    busy = true;
    shipFieldsChanged = false;
    try {
      const { items, subtotal } = quote(cart);
      const payload = orderPayload(items);
      const cartSignature = JSON.stringify(payload);
      const shippingCents = method === 'shipping' ? selectedQuote.shippingCents : 0;
      if (method === 'shipping' && selectedQuote.signature !== cartSignature) throw new Error('Calculate shipping again before paying.');
      let shippingContact;
      if (method === 'shipping') {
        const f = new FormData(shippingForm);
        shippingContact = { name: f.get('recipient'), email: f.get('email'), phone: f.get('phone'),
          address: { line1: f.get('line1'), line2: f.get('line2'), city: f.get('city'), state: f.get('state'),
            postal_code: f.get('postal_code'), country: 'US' } };
      }
      // Hash the address in the retry fingerprint; do not persist private fields in browser storage.
      const signature = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(
        JSON.stringify({ payload, method, shippingCents, shippingContact })
      ))), value => value.toString(16).padStart(2,'0')).join('');
      const previous = JSON.parse(sessionStorage.getItem(requestKey) || 'null');
      const requestId = previous?.signature === signature && Date.now() - previous.created < 6 * 60 * 60 * 1000
        ? previous.requestId : crypto.randomUUID();
      sessionStorage.setItem(requestKey, JSON.stringify({ signature, requestId, created: Date.now() }));
      $('pay').disabled = true;
      status.textContent = 'Opening secure checkout…';
      const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId, items: payload, fulfillment: method, shippingCents, shippingContact }) });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409) sessionStorage.removeItem(requestKey);
        throw new Error(result.error || 'Checkout is unavailable.');
      }
      const destination = new URL(result.url);
      if (result.subtotal !== subtotal || result.shippingCents !== shippingCents ||
          result.total !== subtotal + shippingCents || destination.origin !== 'https://checkout.stripe.com') {
        throw new Error('Unexpected checkout response. No payment was made.');
      }
      const currentItems = orderPayload(quote(cart).items);
      if (JSON.stringify(currentItems) !== cartSignature || deliveryMethod !== method ||
          method === 'shipping' && (deliveryQuote !== selectedQuote || shipFieldsChanged)) {
        throw new Error('Your cart or delivery info changed. Review it before checking out.');
      }
      location.assign(destination.href);
    } catch (error) { status.textContent = error.message; busy = false; renderCart(); }
  });
  for (const product of Object.values(catalog)) $(product.sign ? 'family-signs' : 'ornaments').append(catalogCard(product));
  renderCart();
})();

