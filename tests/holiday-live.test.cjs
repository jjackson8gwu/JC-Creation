const { test } = require('node:test');
const assert = require('node:assert/strict');
const { liveConfig, liveSessionParams, createLiveSession } = require('../netlify/lib/holiday-live');
const origin = new URL('https://www.jccreations.xyz');
const base = { JCC_HOLIDAY_LIVE:'true', JCC_HOLIDAY_RUNTIME:'production', JCC_HOLIDAY_STRIPE_ACCOUNT:'acct_fixture',
  JCC_HOLIDAY_NC_TAX_READY:'true', JCC_HOLIDAY_SUPABASE_URL:'https://fixture.supabase.co', SUPABASE_URL:'https://fixture.supabase.co',
  SUPABASE_SERVICE_KEY:'fixture', JCC_HOLIDAY_WEBHOOK_SECRET:'whsec_fixture', JCC_HOLIDAY_STRIPE_KEY:'rk_live_fixture',
  JCC_HOLIDAY_PICKUP_TAX_LOCATION:'taxloc_fixture' };
const config = liveConfig(origin.href, base);
const id = 'd2e5f7c0-26e8-41bc-9ab3-c9f3809dd454';
const pickup = { items:[{ name:'Design', notes:'Private names', quantity:1,cents:500 }], subtotal:500,
  delivery:{ method:'pickup', shippingCents:0 } };
const shipping = { ...pickup, delivery:{ method:'shipping', shippingCents:1000, contact:{
  name:'Sample', email:'sample@example.com', phone:'5555555555', address:{ line1:'123 Example',city:'Charlotte',state:'NC',postal_code:'28202',country:'US' }
} } };
test('live handler stays off on preview, wrong merchant/database, test credentials, or missing tax readiness', () => {
  assert.ok(config);
  assert.equal(liveConfig('https://deploy-preview-1--jcc.netlify.app/',base), null);
  for (const [key,value] of Object.entries({ JCC_HOLIDAY_RUNTIME:'deploy-preview', SUPABASE_URL:'https://test.supabase.co',
    JCC_HOLIDAY_STRIPE_ACCOUNT:'bad-account', JCC_HOLIDAY_STRIPE_KEY:'rk_test_fixture', JCC_HOLIDAY_NC_TAX_READY:'false',
    JCC_HOLIDAY_PICKUP_TAX_LOCATION:undefined, JCC_HOLIDAY_LIVE:'false'
  })) assert.equal(liveConfig(origin.href,{ ...base,[key]:value }),null,key);
});
test('pickup is tied to the confirmed Stripe location; shipping uses the saved delivery address', () => {
  const p = liveSessionParams(pickup,id,config);
  assert.equal(p.get('line_items[0][price_data][product_data][tax_details][performance_location]'),'taxloc_fixture');
  assert.equal(p.get('line_items[0][price_data][tax_behavior]'),'exclusive');
  assert.equal(p.get('automatic_tax[enabled]'),'true');
  assert.equal(p.get('allowed_payment_method_types[0]'),'card');
  assert.equal(p.get('customer'),null);
  assert.equal(p.get('metadata[holiday_live_id]'),id);
  assert.equal(p.toString().includes('Private+names'),false);
  assert.throws(() => liveSessionParams(shipping,id,config));
  const s = liveSessionParams(shipping,id,config,'cus_fixture');
  assert.equal(s.get('customer'),'cus_fixture');
  assert.equal(s.has('shipping_address_collection[allowed_countries][0]'),false);
  assert.equal(s.get('line_items[0][price_data][product_data][tax_details][performance_location]'),null);
  assert.equal(s.get('line_items[1][price_data][product_data][tax_code]'),'txcd_92010001');
  assert.equal(s.get('line_items[1][price_data][tax_behavior]'),'exclusive');
});
test('live session rejects another Stripe account, inconsistent totals, and unresolved shipping tax', async () => {
  for (const status of ['complete','requires_location_inputs']) {
    const requests = [];
    const stripe = async (path, opts) => {
      requests.push(path);
      if (path === 'account') return {id:base.JCC_HOLIDAY_STRIPE_ACCOUNT};
      if (path === 'customers') {
        assert.equal(opts.params.get('shipping[address][postal_code]'),'28202');
        assert.equal(opts.idempotencyKey,'holiday-live-v2:customer:'+id);
        return {id:'cus_fixture', livemode:true};
      }
      assert.equal(opts.params.get('customer'),'cus_fixture');
      assert.equal(opts.idempotencyKey,'holiday-live-v2:session:'+id);
      return { amount_total:1598, amount_subtotal:1500, total_details:{amount_tax:98}, currency:'usd', automatic_tax:{ enabled:true,status } };
    };
    if (status === 'complete') await createLiveSession(shipping,id,config,stripe);
    else await assert.rejects(createLiveSession(shipping,id,config,stripe),/tax or amount/);
    assert.deepEqual(requests,['account','customers','checkout/sessions']);
  }
  await assert.rejects(createLiveSession(pickup,id,config,async () => ({id:'acct_other'})),/account/);
  await assert.rejects(createLiveSession(pickup,id,config,async (p) => p === 'account'
    ? {id:base.JCC_HOLIDAY_STRIPE_ACCOUNT} : {automatic_tax:{enabled:true},amount_subtotal:500,amount_total:535,currency:'usd'}),/tax or amount/);
});
test('dedicated webhook signs raw event, saves separately added tax, and keeps receiving after storefront pause', async () => {
  const { createHmac } = require('node:crypto');
  const { handler } = require('../netlify/functions/holiday-live-webhook');
  const savedEnv = process.env, savedFetch = global.fetch, writes = [];
  try {
    process.env = {...savedEnv,...base,JCC_HOLIDAY_LIVE:'false',JCC_HOLIDAY_NC_TAX_READY:'false'};
    global.fetch = async (url, request) => {
      assert.match(url,/\/rpc\/finish_holiday_live$/);
      writes.push(JSON.parse(request.body));
      return {ok:true,json:async()=>({ok:true})};
    };
    const session = { id:'cs_live_fixture', livemode:true, status:'complete', payment_status:'paid', client_reference_id:id,
      metadata:{holiday_live_id:id}, currency:'usd', amount_subtotal:500, amount_total:534,
      total_details:{amount_tax:34}, automatic_tax:{enabled:true,status:'complete'} };
    function signed(value) {
      const body = JSON.stringify(value), t = Math.floor(Date.now()/1000);
      const v1 = createHmac('sha256',base.JCC_HOLIDAY_WEBHOOK_SECRET).update(t+'.').update(body).digest('hex');
      return {httpMethod:'POST',rawUrl:origin.href,body,headers:{'stripe-signature':'t='+t+',v1='+v1}};
    }
    const evt = {id:'evt_fixture',type:'checkout.session.completed',livemode:true,data:{object:session}};
    const req = signed(evt);
    assert.equal((await handler({...req,body:req.body+' '})).statusCode,400);
    assert.equal((await handler(signed({...evt,livemode:false}))).statusCode,400);
    assert.equal((await handler(signed({...evt,data:{object:{...session,metadata:{reservation_id:id}}}}))).statusCode,200);
    assert.equal(writes.length,0);
    assert.equal((await handler(req)).statusCode,200);
    assert.equal(writes[0].paid_total,534);
    assert.equal(writes[0].included_tax,34);
    assert.equal(writes[0].tax_complete,true);
  } finally { process.env = savedEnv; global.fetch = savedFetch; }
});
test('production checkout stays unavailable without the same-site product-photo directory and complete shipping weights', async () => {
  const { handler } = require('../netlify/functions/holiday-checkout');
  const saved = process.env;
  const ev = {rawUrl:origin.href,httpMethod:'GET'};
  try {
    process.env = {...saved,...base,JCC_HOLIDAY_SHIPPING_WEIGHTS:'{"defaultOrnamentOz":1,"defaultSignOz":5}'};
    const state = async () => JSON.parse((await handler(ev)).body);
    assert.equal((await state()).available,false);
    process.env.JCC_HOLIDAY_PHOTO_BASE='https://other.example.com/storage/v1/object/public/holiday/';
    assert.equal((await state()).available,false);
    process.env.JCC_HOLIDAY_PHOTO_BASE='https://fixture.supabase.co/storage/v1/object/public/holiday/';
    assert.equal((await state()).available,true);
    process.env.JCC_HOLIDAY_SHIPPING_WEIGHTS='{}';
    assert.equal((await state()).available,false);
  } finally { process.env=saved; }
});

