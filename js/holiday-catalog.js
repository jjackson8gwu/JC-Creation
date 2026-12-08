// Shared by the category, the cart, and the server. Client prices are never used.
(function (root, build) {
  const api = build();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.JCCHoliday = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const names = [
    'Candy Cane', 'Christmas Bulb', 'Christmas', 'Christmas Tree', 'Christmas Wreath',
    'Cozy Coupe', 'Dog Bone', 'Dog Paw', 'Gingerbread', 'Gnome', 'Grinch',
    'Highland Cow', 'Highland Cow Tree', 'Hot Cocoa', 'Letter', 'Mickey Head', 'Minecraft',
    'Monster Truck', 'Nutcracker', 'Penguin', 'Pikachu', 'Reindeer', 'Santa',
    'Snowflake', 'Snowman Name 2', 'Tree Topper',
  ];
  const slug = text => text.toLowerCase().replaceAll(' ', '-');
  const catalog = Object.freeze(Object.fromEntries([
    ...names.map(n => [n === 'Snowman Name 2' ? 'Snowman Name 2 Ornament' : n + ' Name Ornament',
      ['Gingerbread', 'Reindeer'].includes(n) ? 'variant' : 'name']),
    ['Scrabble Family Ornament', 'scrabble'], ['Snowflake Family Name Ornament', 'family'],
    ['Snowman Family Sign', 'sign'], ['Gingerbread Family Sign', 'sign'],
  ].map(([name, type]) => {
    const id = 'holiday-' + slug(name);
    return [id, Object.freeze({ id, name, type, sign: type === 'sign', cents: type === 'sign' ? 1500 : 500 })];
  })));
  const characters = Object.freeze(['Adult Male', 'Adult Female', 'Child Male', 'Child Female', 'Cat', 'Dog']);
  const variants = Object.freeze(['Boy', 'Girl']);
  const MAX_LINES = 60;
  const MAX_UNITS = 300;
  function lineText(value, label, max = 64) {
    const result = typeof value === 'string' ? value.trim().normalize('NFC') : '';
    if (!result || Array.from(result).length > max || /[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(result)) {
      throw new Error(label + ' must be 1–' + max + ' characters on one line.');
    }
    return result;
  }
  function allowed(value, choices, label) {
    if (!choices.includes(value)) throw new Error('Select ' + label + '.');
    return value;
  }
  function rows(value, max, label, map) {
    if (!Array.isArray(value) || !value.length || value.length > max) {
      throw new Error('Enter between 1 and ' + max + ' ' + label + '.');
    }
    return value.map(map);
  }
  function normalize(product, value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Enter personalization for ' + product.name + '.');
    if (product.type === 'name') return { name: lineText(value.name, 'Name') };
    if (product.type === 'variant') {
      return { name: lineText(value.name, 'Name'), variant: allowed(value.variant, variants, 'Boy or Girl') };
    }
    if (product.type === 'sign') {
      // An input-size safeguard, not a promise that every layout is manufacturable.
      return { heading: lineText(value.heading, 'Text at the top', 100),
        members: rows(value.members, MAX_UNITS, 'characters', (row, i) => ({
          name: lineText(row?.name, 'Name ' + (i + 1)),
          character: allowed(row?.character, characters, 'a character for position ' + (i + 1)),
        })) };
    }
    const result = { names: rows(value.names, 9, 'names', (name, i) => lineText(name, 'Name ' + (i + 1))) };
    if (product.type === 'scrabble') {
      result.headingStyle = allowed(value.headingStyle, ['family', 'christmas'], 'a heading');
      result.heading = value.headingStyle === 'family' ? lineText(value.heading, 'Family name or custom text') : 'Merry Christmas';
    }
    return result;
  }
  function summarize(product, details) {
    if (product.type === 'sign') return [
      'Text at the top: ' + details.heading,
      'Left to right:',
      ...details.members.map(({ name, character }, i) => (i + 1) + '. ' + name + ' (' + character + ')'),
    ];
    if (details.names) return [
      ...(details.heading ? [(details.headingStyle === 'family' ? 'Family name or custom text: ' : 'Heading: ') + details.heading] : []),
      ...details.names.map((name, i) => 'Name ' + (i + 1) + ': ' + name),
    ];
    return ['Name: ' + details.name, ...(details.variant ? ['Style: ' + details.variant] : [])];
  }
  function quote(raw) {
    if (!Array.isArray(raw) || !raw.length || raw.length > MAX_LINES) throw new Error('Add 1–' + MAX_LINES + ' distinct lines.');
    const items = raw.map(item => {
      const product = item && Object.hasOwn(catalog, item.id) && catalog[item.id];
      if (!product || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > MAX_UNITS) {
        throw new Error('Unknown item or invalid quantity.');
      }
      const customization = normalize(product, item.customization);
      return { id: product.id, name: product.name, sign: product.sign, quantity: item.quantity,
        customization, notes: summarize(product, customization).join('\n') };
    });
    if (items.reduce((n, item) => n + item.quantity, 0) > MAX_UNITS) throw new Error('This cart is too large; contact us for a bulk order.');
    const ornaments = items.reduce((n, item) => n + (item.sign ? 0 : item.quantity), 0);
    const bulk = ornaments >= 20;
    for (const item of items) item.cents = item.sign ? 1500 : bulk ? 200 : 500;
    return { items, ornaments, bulk, subtotal: items.reduce((n, item) => n + item.quantity * item.cents, 0) };
  }
  return Object.freeze({ catalog, characters, variants, normalize, quote, summarize });
});

