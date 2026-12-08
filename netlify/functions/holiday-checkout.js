const { json, rpc } = require('../lib/checkout');
const { quote } = require('../../js/holiday-catalog');
const { quoteDelivery, shippingWeights, shippingContact } = require('../lib/holiday-delivery');

const { liveEnvironment, liveConfig, createLiveSession } = require('../lib/holiday-live');

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function readPhotoBase(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !url.pathname.endsWith('/')) return null;
    if (!url.pathname.startsWith('/storage/v1/object/public/')) return null;
    const store = new URL(process.env.JCC_HOLIDAY_SUPABASE_URL);
    if (url.origin !== store.origin) return null;
    return url.toString();
  } catch { return null; }
}

exports.handler = async event => {
  const live = liveConfig(event.rawUrl);
  const liveAdmin = liveEnvironment(event.rawUrl);
  const weights = shippingWeights(process.env.JCC_HOLIDAY_SHIPPING_WEIGHTS);
  const photoBase = liveAdmin ? readPhotoBase(process.env.JCC_HOLIDAY_PHOTO_BASE) : null;
  const ready = Boolean(live && photoBase && [weights?.defaultOrnamentOz, weights?.defaultSignOz]
    .every(oz => Number.isFinite(oz) && oz > 0 && oz <= 25));
  if (event.httpMethod === 'GET') {
    const publicKey = process.env.JCC_HOLIDAY_LIVE_PUBLIC_KEY?.trim();
    const databaseURL = process.env.SUPABASE_URL?.trim().replace(/\/$/, '');
    let ownerAdmin = null;
    // Publishable key only; never return a service role or legacy JWT.
    if (liveAdmin && /^sb_publishable_[a-zA-Z0-9_-]+$/.test(publicKey || '') &&
        /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(databaseURL || '')) {
      ownerAdmin = { databaseURL, publicKey };
    }
    return json(200, { available: ready, ownerAdmin, photoBase, shippingAvailable: ready });
  }
  if (event.httpMethod !== 'POST') return json(405, { error: 'Use POST.' });
  if (!ready) return json(503, { error: 'Holiday card checkout is not available yet.' });
  let requestId, reservation;
  try {
    if (event.isBase64Encoded || (event.body || '').length > 100_000) throw new Error('Cart is too large.');
    const body = JSON.parse(event.body || '{}');
    reservation = quote(body.items);
    const method = body.fulfillment ?? 'pickup';
    const delivery = quoteDelivery(reservation, method, weights);
    if (body.action === 'quote') return json(200, {
      ...delivery, subtotal: reservation.subtotal, total: reservation.subtotal + delivery.shippingCents
    });
    if (!uuid.test(body.requestId || '')) throw new Error('Refresh and try checkout again.');
    requestId = body.requestId;
    if (method === 'shipping') {
      if (body.shippingCents !== delivery.shippingCents) throw new Error('Review your updated shipping price before paying.');
      delivery.contact = shippingContact(body.shippingContact);
    }
    reservation.delivery = delivery;
    reservation.tax_behavior = 'exclusive';
  } catch (error) {
    return json(400, { error: error instanceof SyntaxError ? 'Invalid cart.' : error.message });
  }
  try {
    const held = await rpc('reserve_holiday_live', {
      request_id: requestId, snapshot: reservation, subtotal: reservation.subtotal
    });
    if (!held.ok) return json(409, { error: 'This checkout already changed or ended. Start a new checkout.' });
    const session = await createLiveSession(reservation, requestId, live);
    const link = new URL(session.url || '');
    if (session.livemode !== true || !session.id?.startsWith('cs_live_') || link.origin !== 'https://checkout.stripe.com') {
      throw new Error('Unexpected session mode or origin');
    }
    const linked = await rpc('link_holiday_live', { request_id: requestId, session_id: session.id });
    if (!linked.ok) throw new Error('Session not linked');
    return json(200, { url: link.href, subtotal: reservation.subtotal,
      shippingCents: reservation.delivery.shippingCents,
      beforeTax: reservation.subtotal + reservation.delivery.shippingCents,
      taxCents: session.total_details?.amount_tax ?? null, total: session.amount_total });
  } catch {
    return json(502, { error: 'Card checkout could not start. Retry without changing your cart.' });
  }
};

