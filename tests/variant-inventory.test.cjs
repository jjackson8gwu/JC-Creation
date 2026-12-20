const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const storefront=fs.readFileSync('script.js','utf8');
const admin=fs.readFileSync('admin.html','utf8');
const excerpt=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)+1));
const p={id:'paw',name:'Paw',customOptions:[{label:'Color Combination',values:['Purple:Turquoise','Pink:Black']}],variantStock:{'Purple:Turquoise':1,'Pink:Black':0}};
const row=(value,quantity)=>({id:'paw',quantity,selections:{'Color Combination':value}});
const ctx=vm.createContext({cart:[],console});
vm.runInContext(excerpt(storefront,'function escapeOptionText','function openOptionsSelection'),ctx);
test('fixed combinations act as separate stock pools',()=>{
 assert.equal(ctx.trackedOptionRemaining(p,'Purple:Turquoise',[]),1);
 assert.equal(ctx.trackedOptionRemaining(p,'Pink:Black',[]),0);
 assert.equal(ctx.trackedOptionRemaining(p,'Purple:Turquoise',[row('Purple:Turquoise',1)]),0);
 assert.equal(ctx.trackedOptionRemaining({...p,variantStock:null},'Pink:Black',[]),null);
});
test('cart recheck detects sold-out, stale and summed duplicate rows',()=>{
 assert.equal(ctx.trackedCartProblem({products:[p]},[row('Purple:Turquoise',1)]),null);
 assert.match(ctx.trackedCartProblem({products:[p]},[row('Pink:Black',1)]),/only 0/);
 assert.match(ctx.trackedCartProblem({products:[p]},[row('Purple:Turquoise',1),row('Purple:Turquoise',1)]),/only 1/);
 assert.match(ctx.trackedCartProblem({products:[p]},[{id:'paw',quantity:1}]),/choose/);
 assert.match(ctx.trackedCartProblem({products:[p]},[row('not-a-pair',1)]),/choose/);
});
test('admin derives total and requires explicit nonnegative whole counts',()=>{
 let fields={'f-trackVariants':{checked:true},'f-madeToOrder':{checked:false},'f-requiresColor':{checked:false},'f-priceVaries':{checked:false},'f-quantity':{value:0}};
 const a=vm.createContext({variantSchemaAvailable:true,document:{getElementById:k=>fields[k]},getAdminCustomOptions:()=>p.customOptions});
 vm.runInContext(excerpt(admin,'let adminOptionsArr = [];','function toggleOptionsBuilder'),a);
 vm.runInContext("adminOptionsArr=getAdminCustomOptions(); variantDraft['Purple:Turquoise']='1'; variantDraft['Pink:Black']='0';",a);
 a.updateVariantTotal(); assert.equal(fields['f-quantity'].value,1); assert.equal(fields['f-quantity'].disabled,true);
 assert.deepEqual(JSON.parse(JSON.stringify(a.readVariantStock())),p.variantStock);
 vm.runInContext("variantDraft['Pink:Black']=''",a);assert.throws(()=>a.readVariantStock(),/whole/);
 vm.runInContext("variantDraft['Pink:Black']='1.5'",a);assert.throws(()=>a.readVariantStock(),/whole/);
});
