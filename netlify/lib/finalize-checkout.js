const { rpc } = require('./checkout');
const { recipe } = require('./store-live');

async function finalizeSession(session, kind, live = session.livemode) {
  const paid = session.payment_status === 'paid';
  if (!paid && session.status !== 'expired') return { ok: false };
  if (session.metadata?.jcc_pricing === recipe) {
    if (live !== true || session.livemode !== true || !/^cs_live_[A-Za-z0-9]+$/.test(session.id || '') ||
        (paid && (session.automatic_tax?.enabled !== true || session.automatic_tax?.status !== 'complete' ||
         !Number.isInteger(session.total_details?.amount_tax)))) return { ok: false };
    const details = {
      request_id: kind === 'shipping' ? session.metadata.shipping_reservation_id : session.metadata.reservation_id,
      session_id: session.id, is_paid: paid, subtotal: session.amount_subtotal ?? null,
      tax: session.total_details?.amount_tax ?? null, total: session.amount_total ?? null, currency: session.currency ?? null
    };
    return kind === 'shipping' ? rpc('finish_live_shipping_checkout', details)
      : rpc('finish_live_pickup_checkout', { ...details,
          buyer_name: session.customer_details?.name || 'Online customer', buyer_email: session.customer_details?.email || '' });
  }
  // Existing test-mode checkout remains compatible, but a live session cannot use the legacy recipe.
  if (live === true) return { ok: false };
  if (kind === 'shipping') {
    return rpc('finish_shipping_checkout', {
      request_id: session.metadata.shipping_reservation_id, session_id: session.id, is_paid: paid,
      subtotal: session.amount_subtotal, shipping: session.total_details?.amount_shipping,
      tax: session.total_details?.amount_tax, total: session.amount_total,
      currency: session.currency, test_mode: !live
    });
  }
  return rpc('finish_pickup_checkout', {
    request_id: session.metadata.reservation_id, stripe_session: session.id, is_paid: paid,
    subtotal: session.amount_subtotal, currency: session.currency,
    buyer_name: session.customer_details?.name || 'Online customer',
    buyer_email: session.customer_details?.email || '', test_mode: !live
  });
}

module.exports = { finalizeSession };

