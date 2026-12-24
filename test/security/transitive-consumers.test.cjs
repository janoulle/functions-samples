const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {createRequire}=require('node:module');
const store=path.resolve('node_modules/.pnpm');
async function consumers(name) {
 const entries=(await fs.readdir(store)).filter(entry=>entry.startsWith(name+'@')&&!entry.endsWith('.yaml'));
 assert.ok(entries.length,'Installed consumer missing: '+name);
 return entries.map(entry=>createRequire(path.join(store,entry,'node_modules',name,'package.json')));
}
test('The actual rimraf consumers remove only the matching synthetic files',async()=>{
 for(const requireConsumer of await consumers('rimraf')) {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'synthetic-rimraf-'));
  try {
   await fs.writeFile(path.join(dir,'remove.tmp'),'synthetic');
   await fs.writeFile(path.join(dir,'keep.txt'),'synthetic');
   const {rimraf}=requireConsumer('rimraf');
   await rimraf(path.join(dir,'*.tmp'),{glob:true});
   assert.deepEqual(await fs.readdir(dir),['keep.txt']);
  } finally {await fs.rm(dir,{recursive:true,force:true});}
 }
});
test('Gaxios keeps its mocked request contract after transitive upgrades',async()=>{
 for(const requireConsumer of await consumers('gaxios')) {
  let count=0;
  const {Gaxios}=requireConsumer('gaxios');
  const client=new Gaxios({fetchImplementation:async(url,options)=>{
   count++;
   assert.equal(new URL(typeof url==='string'?url:(url.url || url.href)).origin,'https://synthetic.invalid');
   return new Response(JSON.stringify({synthetic:true}),{status:200,headers:{'content-type':'application/json'}});
  }});
  const result=await client.request({url:'https://synthetic.invalid/fixture',retry:false});
  assert.deepEqual(result.data,{synthetic:true});assert.equal(count,1);
 }
});
test('The upgraded UUID branch retains the SDK string parsing contract',async()=>{
 const stores=(await fs.readdir(store)).filter(entry=>entry.startsWith('uuid@11.1.1'));
 assert.ok(stores.length,'Patched UUID branch is installed');
 for(const entry of stores) {
  const requireConsumer=createRequire(path.join(store,entry,'node_modules/uuid/package.json'));
  const uuid=requireConsumer('uuid');
  const value='123e4567-e89b-42d3-a456-426614174000';
  assert.equal(uuid.validate(value),true);
  assert.equal(uuid.stringify(uuid.parse(value)),value);
 }
});
