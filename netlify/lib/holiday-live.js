// Production-only configuration. Sandbox, deploy previews and the regular shop keep separate settings.
const { stripeRequest } = require('./holiday-stripe');
const productionOrigin = 'https://www.jccreations.xyz';
const apiVersion = '2026-11-18.endive';

function liveEnvironment(rawUrl, env = process.env) {
  try {
    return env.JCC_HOLIDAY_RUNTIME === 'production' &&
      new URL(rawUrl).origin === productionOrigin &&
      /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(env.JCC_HOLIDAY_SUPABASE_URL || '') &&
      env.SUPABASE_URL?.trim().replace(/\/$/, '') === env.JCC_HOLIDAY_SUPABASE_URL &&
      Boolean(env.SUPABASE_SERVICE_KEY?.trim());
  } catch { return false; }
}

function liveConfig(rawUrl, env = process.env) {
  const key = env.JCC_HOLIDAY_STRIPE_KEY?.trim();
  const pickupLocation = env.JCC_HOLIDAY_PICKUP_TAX_LOCATION?.trim();
  if (!liveEnvironment(rawUrl, env) || env.JCC_HOLIDAY_LIVE !== 'true' ||
      !/^acct_[A-Za-z0-9]+$/.test(env.JCC_HOLIDAY_STRIPE_ACCOUNT || '') || env.JCC_HOLIDAY_NC_TAX_READY !== 'true' ||
      !webhookSecret(rawUrl, env) || !/^rk_live_[A-Za-z0-9]+$/.test(key || '') ||
      !/^taxloc_[A-Za-z0-9]+$/.test(pickupLocation || '')) return null;
  return { key, pickupLocation, account: env.JCC_HOLIDAY_STRIPE_ACCOUNT, origin: new URL(productionOrigin) };
}

function webhookSecret(rawUrl, env = process.env) {
  const secret = env.JCC_HOLIDAY_WEBHOOK_SECRET;
  return liveEnvironment(rawUrl, env) && /^whsec_[A-Za-z0-9]+$/.test(secret || '') ? secret : null;
}

function liveSessionParams(order, id, { origin, pickupLocation }, customer) {
  const url = new URL('/order/Christmas_Ornaments.html', origin).href;
  const params = new URLSearchParams({
    mode: 'payment', 'client_reference_id': id, 'metadata[holiday_live_id]': id,
    'automatic_tax[enabled]': 'true', 'adaptive_pricing[enabled]': 'false', 'allowed_payment_method_types[0]': 'card',
    success_url: url + '?holiday_payment=returned', cancel_url: url + '?holiday_payment=canceled',
    billing_address_collection: 'required'
  });
  const shipping = order.delivery?.method === 'shipping';
  if (shipping ? !/^cus_[a-zA-Z0-9]+$/.test(customer || '') : !/^taxloc_[a-zA-Z0-9]+$/.test(pickupLocation || '')) {
    throw new Error('Tax location unavailable');
  }
  function addLine(i, name, quantity, cents, code, location) {
    const line = `line_items[${i}]`;
    const price = line + '[price_data]';
    const product = price + '[product_data]';
    params.set(line + '[quantity]', quantity);
    params.set(price + '[currency]', 'usd');
    params.set(price + '[tax_behavior]', 'exclusive');
    params.set(price + '[unit_amount]', cents);
    params.set(product + '[name]', name);
    if (location) {
      params.set(product + '[tax_details][tax_code]', code);
      params.set(product + '[tax_details][performance_location]', location);
    } else {
      params.set(product + '[tax_code]', code);
    }
  }
  order.items.forEach((item, i) => addLine(i, item.name, item.quantity, item.cents,
    'txcd_99999999', shipping ? undefined : pickupLocation));
  if (shipping) {
    addLine(order.items.length, 'Standard USPS shipping', 1, order.delivery.shippingCents, 'txcd_92010001');
    params.set('customer', customer);
    // Saved shipping determines tax. Do not collect a second shipping address in Stripe.
    params.set('customer_update[address]', 'auto');
    const { contact } = order.delivery;
    params.set('payment_intent_data[shipping][name]', contact.name);
    params.set('payment_intent_data[shipping][phone]', contact.phone);
    for (const [field, value] of Object.entries(contact.address)) {
      if (value) params.set('payment_intent_data[shipping][address][' + field + ']', value);
    }
  }
  return params;
}

async function createLiveSession(order, id, config, request = stripeRequest) {
  const opts = { key: config.key, version: apiVersion };
  // Confirm the restricted key belongs to this merchant (not just that it is live).
  const owner = await request('account', opts);
  if (owner.id !== config.account) throw new Error('Unexpected Stripe account');
  let customer;
  if (order.delivery?.method === 'shipping') {
    const { contact: c } = order.delivery;
    const params = new URLSearchParams({
      name: c.name, email: c.email, phone: c.phone,
      'shipping[name]': c.name, 'shipping[phone]': c.phone, 'tax[validate_location]': 'immediately'
    });
    for (const [field, value] of Object.entries(c.address)) {
      if (value) params.set('shipping[address][' + field + ']', value);
    }
    const saved = await request('customers', { ...opts, method: 'POST', params,
      idempotencyKey: 'holiday-live-v2:customer:' + id });
    if (saved.livemode !== true || !/^cus_[a-zA-Z0-9]+$/.test(saved.id || '')) throw new Error('Unexpected Stripe customer mode');
    customer = saved.id;
  }
  const session = await request('checkout/sessions', { ...opts, method: 'POST',
    params: liveSessionParams(order, id, config, customer), idempotencyKey: 'holiday-live-v2:session:' + id });
  const beforeTax = order.subtotal + order.delivery.shippingCents;
  const tax = session.total_details?.amount_tax ?? (session.automatic_tax?.status === 'complete' ? null : 0);
  if (!Number.isSafeInteger(tax) || tax < 0 || session.automatic_tax?.enabled !== true || session.currency !== 'usd' ||
      session.amount_total !== beforeTax + tax || session.amount_subtotal !== beforeTax ||
      (customer && session.automatic_tax.status !== 'complete')) throw new Error('Unexpected Stripe tax or amount');
  return session;
}
module.exports = { liveEnvironment, webhookSecret, liveConfig, liveSessionParams, createLiveSession };

