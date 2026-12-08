const origin = 'https://www.jccreations.xyz';
const recipe = 'store-exclusive-v2';
const active = (env = process.env) => /^[sr]k_live_/.test(env.STRIPE_SECRET_KEY || '');
function config(url, env = process.env) {
  try {
    return active(env) && new URL(url).origin === origin &&
      env.STRIPE_STORE_LIVE === 'true' &&
      env.STRIPE_STORE_TAX_READY === 'true' &&
      /^acct_[A-Za-z0-9]+$/.test(env.STRIPE_STORE_LIVE_ACCOUNT || '') &&
      /^taxloc_[A-Za-z0-9]+$/.test(env.STRIPE_STORE_PICKUP_TAX_LOCATION || '')
      ? { recipe, origin, stripe_account_id: env.STRIPE_STORE_LIVE_ACCOUNT, livemode: true,
          pickup_tax_location: env.STRIPE_STORE_PICKUP_TAX_LOCATION } : null;
  } catch { return null; }
}
function price(params, index, item, { location, shipping } = {}) {
  const pre = `line_items[${index}]`;
  const field = `${pre}[price_data]`;
  const product = `${field}[product_data]`;
  const code = shipping ? 'txcd_92010001' : 'txcd_99999999';
  params.set(pre + '[quantity]', item.quantity);
  params.set(field + '[currency]', 'usd');
  params.set(field + '[unit_amount]', item.cents);
  params.set(field + '[tax_behavior]', 'exclusive');
  params.set(product + '[name]', item.name);
  if (location) {
    params.set(product + '[tax_details][tax_code]', code);
    params.set(product + '[tax_details][performance_location]', location);
  } else params.set(product + '[tax_code]', code);
}
function tag(params) {
  params.set('metadata[jcc_pricing]', recipe);
  params.set('adaptive_pricing[enabled]', 'false');
}
function checkSession(session, expected, shipping) {
  const tax = session.total_details?.amount_tax ?? (session.automatic_tax?.status === 'complete' ? null : 0);
  if (!Number.isSafeInteger(tax) || tax < 0 || session.livemode !== true || session.currency !== 'usd' ||
    session.automatic_tax?.enabled !== true ||
    (shipping && session.automatic_tax.status !== 'complete') ||
    session.amount_total !== expected + tax || session.amount_subtotal !== expected) {
    throw new Error('Unexpected live Stripe checkout amount or tax configuration');
  }
}
module.exports = { active, config, price, tag, checkSession, recipe };
