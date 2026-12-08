(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const status = $('test-order-status');
  const output = $('test-paid-orders');
  let config;
  function append(parent, tag, text) {
    const el = document.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
  }
  fetch('/.netlify/functions/holiday-checkout').then(r => r.json()).then(value => {
    if (!value.ownerAdmin) throw new Error();
    config = value.ownerAdmin;
    $('test-login-button').disabled = false;
  }).catch(() => { status.textContent = 'The holiday order dashboard is not configured.'; });

  $('test-admin-login').addEventListener('submit', async ev => {
    ev.preventDefault();
    if (!config) return;
    $('test-login-button').disabled = true;
    output.replaceChildren();
    status.textContent = 'Checking access…';
    try {
      const headers = { apikey: config.publicKey, 'Content-Type': 'application/json' };
      const auth = await fetch(config.databaseURL + '/auth/v1/token?grant_type=password', {
        method: 'POST', headers, body: JSON.stringify({ email: $('test-email').value.trim(), password: $('test-password').value })
      });
      const login = await auth.json();
      if (!auth.ok || !login.access_token || login.user?.app_metadata?.jcc_admin !== true) throw new Error();
      const table = 'holiday_live_orders';
      const cols = 'id,paid_cents,buyer_name,buyer_email,paid_at,checkout_snapshot,tax_cents,tax_review';
      const res = await fetch(config.databaseURL + '/rest/v1/' + table + '?status=eq.paid&select=' + cols + '&order=paid_at.desc&limit=50',
        { headers: { ...headers, Authorization: 'Bearer ' + login.access_token } });
      if (!res.ok) throw new Error();
      const orders = await res.json();
      status.textContent = orders.length ? orders.length + ' verified paid order(s).' : 'No paid orders yet.';
      for (const order of orders) {
        const block = append(output, 'details', '');
        append(block, 'summary', (order.buyer_name || 'Customer') + ' · $' + (order.paid_cents / 100).toFixed(2) + ' · ' + order.id);
        append(block, 'p', (order.buyer_email || '') + ' · ' + order.paid_at);
        append(block, 'p', order.tax_review ? 'Sales tax needs review' : (order.checkout_snapshot.tax_behavior === 'exclusive' ? 'Sales tax: $' : 'Included sales tax: $') + (order.tax_cents / 100).toFixed(2));
        const delivery = order.checkout_snapshot.delivery;
        if (delivery?.method === 'shipping') {
          const { contact, packedOz, shippingCents } = delivery;
          const address = contact?.address || {};
          append(block, 'strong', 'USPS shipping · $' + (shippingCents / 100).toFixed(2) + ' · packed estimate ' + packedOz + ' oz');
          append(block, 'p', [contact?.name, address.line1, address.line2, address.city, address.state, address.postal_code, contact?.email, contact?.phone].filter(Boolean).join(' · '));
        } else append(block, 'strong', 'Local pickup');
        for (const item of order.checkout_snapshot.items) {
          append(block, 'strong', item.quantity + ' × ' + item.name + ' @ $' + (item.cents / 100).toFixed(2));
          append(block, 'p', item.notes).style.whiteSpace = 'pre-wrap';
        }
      }
    } catch {
      status.textContent = 'Could not read holiday orders. Check your login and owner access.';
    } finally {
      $('test-password').value = '';
      $('test-login-button').disabled = false;
    }
  });
})();
