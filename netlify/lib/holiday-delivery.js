const { parseCustomer } = require('./shipping');

const SHIP_QUOTE_MESSAGE = 'This cart needs a shipping quote. Choose free pickup or contact J&C Creations before paying.';

function shippingWeights(raw = '') {
  try {
    const weights = JSON.parse(raw);
    return weights && !Array.isArray(weights) && typeof weights === 'object' ? weights : null;
  } catch { return null; }
}

// Decimal item weights are rounded up to the next tenth of an ounce,
// then added to one standard 7-oz box. No guessed weights are shipped.
function quoteDelivery(cart, method, weights) {
  if (method === 'pickup') return { method, shippingCents: 0 };
  if (method !== 'shipping' || !weights) throw new Error('Choose an available delivery method.');
  let packedTenths = 70;
  for (const item of cart.items) {
    const oz = Object.hasOwn(weights, item.id) ? weights[item.id] : weights[item.sign ? 'defaultSignOz' : 'defaultOrnamentOz'];
    if (!Number.isFinite(oz) || oz <= 0 || oz > 25) throw new Error(SHIP_QUOTE_MESSAGE);
    packedTenths += Math.ceil(oz * 10) * item.quantity;
  }
  if (packedTenths > 320) throw new Error(SHIP_QUOTE_MESSAGE);
  return { method, shippingCents: packedTenths <= 160 ? 1000 : 1300, packedOz: packedTenths / 10 };
}

function shippingContact(input) {
  const contact = parseCustomer(input);
  const values = [contact.name, contact.email, contact.phone, ...Object.values(contact.address)];
  if (values.some(value => /[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(value))) {
    throw new Error('Enter each shipping field on a single line.');
  }
  return contact;
}
module.exports = { quoteDelivery, shippingWeights, shippingContact };
