const { test } = require('node:test');
const assert = require('node:assert/strict');
const live = require('../netlify/lib/store-live');
const shipping = require('../netlify/lib/shipping');
const good = {
  STRIPE_SECRET_KEY: 'rk_live_dummylocally',
  STRIPE_CHECKOUT_ORIGIN: 'https://www.jccreations.xyz',
  STRIPE_STORE_LIVE_ACCOUNT: 'acct_Test',
  STRIPE_STORE_PICKUP_TAX_LOCATION: 'taxloc_Test',
  STRIPE_STORE_TAX_READY: 'true',
  STRIPE_STORE_LIVE: 'true'
};
const address = { line1:'111 Test Way', city:'Shelby', state:'NC', postal_code:'28150', country:'US' };
const hold = { id:'sample', expires_at:123, shipping_cents:1000,
  customer:{ name:'Test Buyer', email:'test@example.invalid', phone:'5550001111', address },
  checkout_config:{ recipe:live.recipe, origin:good.STRIPE_CHECKOUT_ORIGIN, automatic_tax:true },
  items:[{ name:'Fixed Price Item', quantity:2, cents:500 }] };
test('real card checkout is gated by origin, exact account, tax activation and a pickup location', () => {
  assert.equal(live.config(good.STRIPE_CHECKOUT_ORIGIN,good).stripe_account_id,'acct_Test');
  for (const update of [{ STRIPE_STORE_TAX_READY:'false' }, { STRIPE_STORE_PICKUP_TAX_LOCATION:'' },
    { STRIPE_SECRET_KEY:'rk_test_sample' },{ STRIPE_STORE_LIVE:'false' }])
    assert.equal(live.config(good.STRIPE_CHECKOUT_ORIGIN,{ ...good,...update }),null);
  assert.equal(live.config('https://deploy-preview-4--jccreations.netlify.app',good),null);
});
test('pickup adds tax sourced to the approved pickup location', () => {
  const p = new URLSearchParams();
  live.price(p,0,hold.items[0],{ location:'taxloc_Test' });
  assert.equal(p.get('line_items[0][price_data][product_data][tax_details][performance_location]'),'taxloc_Test');
  assert.equal(p.get('line_items[0][price_data][tax_behavior]'),'exclusive');
  assert.equal(p.get('line_items[0][price_data][unit_amount]'),'500');
});
test('shipping uses saved delivery details and adds applicable shipping tax to the same pre-tax rates', () => {
  const p = shipping.sessionParams(hold,'cus_example');
  assert.equal(shipping.customerParams(hold).get('shipping[address][state]'),'NC');
  assert.equal(shipping.customerParams(hold).get('tax[validate_location]'),'immediately');
  assert.equal(p.get('line_items[1][price_data][product_data][tax_code]'),'txcd_92010001');
  assert.equal(p.get('line_items[1][price_data][unit_amount]'),'1000');
  assert.equal(p.get('line_items[0][price_data][tax_behavior]'),'exclusive');
  assert.equal(p.get('line_items[1][price_data][tax_behavior]'),'exclusive');
  assert.equal(p.get('shipping_options[0][shipping_rate_data][type]'),null);
  assert.equal(p.get('metadata[jcc_pricing]'),live.recipe);
  const legacy=shipping.sessionParams({ ...hold,checkout_config:{ ...hold.checkout_config,recipe:'shipping-v1'} },'cus_example');
  assert.equal(legacy.get('shipping_options[0][shipping_rate_data][tax_behavior]'),'exclusive');
  assert.equal(legacy.get('metadata[jcc_pricing]'),null);
});
test('sessions cannot redirect to Stripe with a wrong gross, currency or shipping tax status', () => {
  const s={ livemode:true, currency:'usd', amount_total:2130, amount_subtotal:2000, total_details:{amount_tax:130},
    automatic_tax:{ enabled:true, status:'complete' } };
  assert.doesNotThrow(()=>live.checkSession(s,2000,true));
  for(const u of [{amount_total:2150},{amount_subtotal:1850},{livemode:false},
    {automatic_tax:{ enabled:true,status:'requires_location_inputs' } }])
    assert.throws(()=>live.checkSession({ ...s,...u },2000,true),/Unexpected/);
});
test('regular live pickup reserves and links one account-scoped, Stripe checkout with tax added', async () => {
  const {handler} = require('../netlify/functions/start-checkout');
  const originalFetch=global.fetch;
  const vars={...good, SUPABASE_URL:'https://data.example.invalid', SUPABASE_SERVICE_KEY:'local-test-credential',
    STRIPE_WEBHOOK_SECRET:'whsec_dummylocally'};
  const prev=Object.fromEntries(Object.keys(vars).map(k=>[k,process.env[k]]));
  Object.assign(process.env,vars);
  const calls=[];
  global.fetch=async(url,options)=>{
    calls.push([url,options]);
    let body;
    if(url.endsWith('/v1/account'))body={id:'acct_Test'};
    else if(url.endsWith('/reserve_live_pickup_checkout')){
      assert.equal(JSON.parse(options.body).live_config.pickup_tax_location,'taxloc_Test');
      body={items:hold.items,expires_at:1796696200};
    }else if(url.endsWith('/v1/checkout/sessions')){
      assert.equal(options.body.get('metadata[jcc_pricing]'),live.recipe);
      assert.equal(options.body.get('line_items[0][price_data][product_data][tax_details][performance_location]'),'taxloc_Test');
      assert.equal(options.body.get('success_url'),'https://www.jccreations.xyz/order/?checkout=returned');
      body={ id:'cs_live_Fixture',url:'https://checkout.stripe.com/c/pay/fixture',livemode:true,currency:'usd',
        amount_total:1000,amount_subtotal:1000,automatic_tax:{enabled:true,status:'requires_location_inputs'} };
    }else if(url.endsWith('/link_live_pickup_checkout')){
      assert.equal(JSON.parse(options.body).session_id,'cs_live_Fixture');body={ok:true};
    }else throw new Error('Unexpected '+url);
    return {ok:true,json:async()=>body};
  };
  try{
    const get={httpMethod:'GET',rawUrl:'https://www.jccreations.xyz/.netlify/functions/start-checkout'};
    assert.equal(JSON.parse((await handler(get)).body).available,true);
    assert.equal(JSON.parse((await handler({...get,rawUrl:'https://deploy-preview-4--jccreations.netlify.app'})).body).available,false);
    const r=await handler({...get,httpMethod:'POST',body:JSON.stringify({requestId:'a0000000-0000-4000-8000-000000000001',items:[{id:'full-catalog-item',quantity:2}]})});
    assert.equal(r.statusCode,200);
    assert.equal(calls.length,4);
  }finally{
    global.fetch=originalFetch;
    for(const [k,v] of Object.entries(prev)) v===undefined ? delete process.env[k] : process.env[k]=v;
  }
});
