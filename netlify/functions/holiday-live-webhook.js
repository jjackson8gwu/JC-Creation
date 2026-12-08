const { createHmac, timingSafeEqual } = require('node:crypto');
const { json, rpc } = require('../lib/checkout');
const { webhookSecret } = require('../lib/holiday-live');
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Use POST' });
  // Keep reconciliation running if storefront checkout is paused.
  const secret = webhookSecret(event.rawUrl);
  if (!secret) {
    return json(503, { error: 'Webhook unavailable' });
  }
  const entries = (event.headers?.['stripe-signature'] || '').split(',').map(s => s.trim().split('='));
  const timestamp = entries.find(([k]) => k === 't')?.[1];
  if (!/^\d+$/.test(timestamp || '') || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) {
    return json(400, { error: 'Invalid webhook signature' });
  }
  const raw = Buffer.from(event.body || '', event.isBase64Encoded ? 'base64' : 'utf8');
  const mac = createHmac('sha256', secret).update(timestamp + '.').update(raw).digest();
  if (!entries.some(([k,v]) => k === 'v1' && /^[a-f0-9]{64}$/i.test(v || '') && timingSafeEqual(mac, Buffer.from(v,'hex')))) {
    return json(400, { error: 'Invalid webhook signature' });
  }
  try {
    const notice = JSON.parse(raw.toString('utf8'));
    const session = notice.data?.object;
    const id = session?.metadata?.holiday_live_id;
    if (!id) return json(200, { received: true });
    if (!uuid.test(id) || notice.livemode !== true || session.livemode !== true ||
        session.client_reference_id !== id || !session.id?.startsWith('cs_live_')) {
      return json(400, { error: 'Invalid holiday payment event' });
    }
    const outcome = notice.type === 'checkout.session.expired' ? 'expired'
      : notice.type === 'checkout.session.async_payment_failed' ? 'failed'
      : ['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(notice.type)
        && session.status === 'complete' && session.payment_status === 'paid' ? 'paid' : null;
    if (!outcome) return json(200, { received: true });
    const saved = await rpc('finish_holiday_live', {
      request_id: id, session_id: session.id, outcome, subtotal: session.amount_subtotal ?? null,
      paid_total: session.amount_total ?? null, currency: session.currency ?? null,
      buyer: session.customer_details?.name ?? '', email: session.customer_details?.email ?? '',
      included_tax: session.total_details?.amount_tax ?? null,
      tax_complete: session.automatic_tax?.enabled === true && session.automatic_tax?.status === 'complete',
      stripe_event: notice.id
    });
    if (!saved.ok) throw new Error('Order not finalized');
    return json(200, { received: true });
  } catch {
    return json(500, { error: 'Could not finalize holiday payment' });
  }
};
