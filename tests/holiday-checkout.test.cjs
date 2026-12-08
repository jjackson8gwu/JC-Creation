const { test } = require('node:test');
const assert = require('node:assert/strict');
const { quote, catalog } = require('../js/holiday-catalog');
const { quoteDelivery, shippingWeights, shippingContact } = require('../netlify/lib/holiday-delivery');
const item = (design, quantity, customization) => ({ id: 'holiday-' + design, quantity, customization });
const reindeer = (qty, name = 'Noël', variant = 'Boy') => item('reindeer-name-ornament', qty, { name, variant });
const cocoa = qty => item('hot-cocoa-name-ornament', qty, { name: "D'Angelo" });
const body = { items: [reindeer(10), cocoa(10), item("gingerbread-family-sign",1,{heading:"The Cabin Crew",members:[{name:"Sam",character:"Adult Female"}]})] };
const sign = item('gingerbread-family-sign', 1, { heading: 'The Cabin Crew', members: [
  { name: 'Sam', character: 'Adult Female' }, { name: 'Scout', character: 'Dog' },
  { name: 'Kit', character: 'Child Male' }
] });

test('30 listings, 28 ornaments and 2 signs', () => {
  assert.equal(Object.keys(catalog).length, 30);
  assert.equal(Object.values(catalog).filter(p => p.sign).length, 2);
});
test('bulk crosses 19 / 20 / 21 mixed units and excludes signs', () => {
  assert.equal(quote([cocoa(10), reindeer(9)]).subtotal, 9500);
  assert.equal(quote([cocoa(10), reindeer(9), sign]).subtotal, 11000);
  assert.equal(quote([cocoa(10), reindeer(10)]).subtotal, 4000);
  assert.equal(quote([cocoa(10), reindeer(11)]).subtotal, 4200);
  assert.equal(quote(body.items).subtotal, 5500);
});
test('styles, personalized lines and sign character order survive quoting', () => {
  const out = quote([reindeer(1), reindeer(1, 'Zoë', 'Girl'), sign]).items;
  assert.equal(out.length, 3);
  assert.match(out[0].notes, /Noël[\s\S]*Boy/);
  assert.match(out[1].notes, /Zoë[\s\S]*Girl/);
  assert.match(out[2].notes, /1\. Sam \(Adult Female\)[\s\S]*2\. Scout \(Dog\)[\s\S]*3\. Kit \(Child Male\)/);
});
test('conditional headings and nine-name maximum', () => {
  const family = (names, headingStyle, heading) => item('scrabble-family-ornament', 1, { names, headingStyle, heading });
  const names = Array.from({ length: 9 }, (_, i) => 'Name ' + (i + 1));
  assert.equal(quote([family(names, 'family', 'Rivera')]).items[0].customization.heading, 'Rivera');
  assert.equal(quote([family(names, 'christmas')]).items[0].customization.heading, 'Merry Christmas');
  assert.throws(() => quote([family(names, 'family')]), /Family name or custom text/);
  assert.throws(() => quote([family([...names, 'Extra'], 'christmas')]), /1 and 9/);
  assert.throws(() => quote([item('snowflake-family-name-ornament', 1, { names: [...names, 'Extra'] })]), /1 and 9/);
});
test('browser prices, invalid styles, IDs and quantities do not override the catalog', () => {
  assert.equal(quote([{ ...cocoa(1), price: 0.01, cents: 1 }]).subtotal, 500);
  assert.throws(() => quote([reindeer(1, 'Sam', 'Unknown')]), /Boy or Girl/);
  assert.throws(() => quote([item('__proto__', 1, {})]), /Unknown/);
  assert.throws(() => quote([cocoa(-1)]), /invalid quantity/);
  assert.throws(() => quote([reindeer(1, 'Sam\nEvan')]), /one line/);
});
const destination = { name: 'Synthetic Shopper', email: 'buyer@example.invalid', phone: '7045550100',
  address: { line1: '123 Test Street', line2: 'Unit 3', city: 'Shelby', state: 'NC', postal_code: '28150', country: 'US' } };
test('weight tiers count packaging once, include all units, and fail closed when unmeasured', () => {
  const one = quote([cocoa(1)]);
  assert.deepEqual(quoteDelivery(one, 'pickup', null), { method: 'pickup', shippingCents: 0 });
  assert.deepEqual(quoteDelivery(one, 'shipping', { defaultOrnamentOz: 9 }), { method: 'shipping', shippingCents: 1000, packedOz: 16 });
  assert.equal(quoteDelivery(one, 'shipping', { defaultOrnamentOz: 9.1 }).shippingCents, 1300);
  const standardOrnaments = { defaultOrnamentOz: 1 };
  const ownerProfile = require('../holiday_shipping_profile.json');
  assert.deepEqual(quoteDelivery(quote([cocoa(20), sign]), 'shipping', ownerProfile), { method: 'shipping', shippingCents: 1300, packedOz: 32 });
  assert.throws(() => quoteDelivery(quote([cocoa(21), sign]), 'shipping', ownerProfile), /shipping quote/);
  assert.equal(quoteDelivery(quote([cocoa(9)]), 'shipping', standardOrnaments).shippingCents, 1000);
  assert.deepEqual(quoteDelivery(quote([cocoa(20)]), 'shipping', standardOrnaments),
    { method: 'shipping', shippingCents: 1300, packedOz: 27 });
  assert.equal(quoteDelivery(quote([cocoa(25)]), 'shipping', standardOrnaments).shippingCents, 1300);
  assert.throws(() => quoteDelivery(quote([cocoa(26)]), 'shipping', standardOrnaments), /shipping quote/);
  assert.equal(quoteDelivery(quote([cocoa(2), sign]), 'shipping', { defaultOrnamentOz: 3, defaultSignOz: 19 }).packedOz, 32);
  assert.throws(() => quoteDelivery(quote([cocoa(2), sign]), 'shipping', { defaultOrnamentOz: 3, defaultSignOz: 19.1 }), /needs a shipping quote/);
  assert.throws(() => quoteDelivery(quote([sign]), 'shipping', { defaultOrnamentOz: 1 }), /needs a shipping quote/);
  assert.throws(() => quoteDelivery(one, 'shipping', shippingWeights('[]')), /available delivery method/);
  assert.equal(shippingContact(destination).address.state, 'NC');
  assert.throws(() => shippingContact({ ...destination, address: { ...destination.address, state: 'HI', postal_code: '96813' } }), /contiguous/);
  assert.throws(() => shippingContact({ ...destination, address: { ...destination.address, postal_code: '96910' } }), /contiguous/);
  assert.throws(() => shippingContact({ ...destination, name: 'Test\nBuyer' }), /single line/);
});

