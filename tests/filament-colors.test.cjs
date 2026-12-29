const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {join} = require('node:path');
const script = fs.readFileSync(join(__dirname,'../script.js'),'utf8');
const admin = fs.readFileSync(join(__dirname,'../admin.html'),'utf8');
function storefrontContext(){
  const document = {
    readyState:'loading',
    addEventListener(){},
    getElementById(){ return null; }
  };
  const sandbox = {localStorage:{getItem(){return '[]';}},window:{addEventListener(){}},document, console, Option: class Option {constructor(text,value){this.text=text;this.value=value;}}};
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox);
  return sandbox;
}
const rows = [
  {id:'Black',name:'Black',image_url:'/images/colors/Black.jpg',is_available:true},
  {id:'BrightGreen',name:'Bright Green',image_url:'/images/colors/BrightGreen.jpg',is_available:true}
];
test('only active catalog rows feed dropdowns, no fallback', async () => {
  const sandbox=storefrontContext();
  let url;
  sandbox.fetch=async (target,opts)=>{url=target;assert.equal(opts.cache,'no-store');return {ok:true,json:async()=>[...rows,{id:'off',name:'Unavailable',is_available:false}]}};
  const available=await sandbox.loadAvailableColors();
  assert.match(url,/is_available=eq.true/);
  assert.deepEqual(Array.from(available,r=>r.name),['Black','Bright Green']);
  const select={replaceChildren(...opts){this.options=opts;}};
  sandbox.populateColorSelect(select,available);
  assert.deepEqual(select.options.map(o=>[o.value,o.text]),[['','Select a color...'],['Black','Black'],['BrightGreen','Bright Green']]);
  sandbox.fetch=async()=>({ok:false});
  await assert.rejects(sandbox.loadAvailableColors(),/unavailable/);
});
test('unavailable or renamed selections are blocked; older carts remain compatible', () => {
  const sandbox=storefrontContext();
  const good={name:'Two color',colors:{primaryId:'Black',primary:'Black',secondaryId:'BrightGreen',secondary:'Bright Green'},colorCount:2};
  assert.equal(sandbox.genericColorCartProblem(rows,[good]),null);
  assert.match(sandbox.genericColorCartProblem(rows.slice(0,1),[good]),/no longer available/);
  const renamed=[rows[0],{...rows[1],name:'New Green'}];
  assert.match(sandbox.genericColorCartProblem(renamed,[good]),/no longer available/);
  assert.equal(sandbox.genericColorCartProblem(rows,[{name:'Old cart',colorCount:1,colors:{primary:'BrightGreen'}}]),null);
  assert.equal(sandbox.genericColorCartProblem([],[{name:'Paw',selections:{'Color Combination':'Purple:Turquoise'}}]),null);
});
test('admin builds an optimistic revision filter and restricts file types', () => {
  const sandbox={};
  vm.createContext(sandbox);
  for(const name of ['colorEditEndpoint','colorPhotoExtension']){
    const re=new RegExp('function '+name+'\\([^]*?\\n}');
    const found=admin.match(re);assert.ok(found);vm.runInContext(found[0],sandbox);
  }
  assert.match(sandbox.colorEditEndpoint({id:'BrightGreen',updated_at:'2026-12-29T16:00:00+00:00'}),/updated_at=eq.*%2B00%3A00/);
  assert.equal(sandbox.colorPhotoExtension({type:'image/jpeg',size:100}),'jpg');
  assert.throws(()=>sandbox.colorPhotoExtension({type:'image/svg+xml',size:100}),/Choose/);
  assert.throws(()=>sandbox.colorPhotoExtension({type:'image/png',size:5242881}),/Choose/);
});
