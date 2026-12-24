const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// VM supplies functional SDK stubs, not a security boundary. The CI container
// disables kernel networking and receives no live provider credentials.
function load(sample, failCommand = false, output = "Image:\n  Format: PNG\n  Description: synthetic-sensitive-tag\n") {
 const calls = {commands:[], downloads:[], uploads:[], writes:[], cleanup:[], logs:[]};
 const fakeFile = name => ({download: async options => calls.downloads.push({name,...options})});
 const bucket = {file:fakeFile, upload: async (file,options) => calls.uploads.push({file,...options})};
 const fs = {promises:{mkdtemp:async prefix => prefix+'fixture',rm:async (...args) => calls.cleanup.push(args)}};
 const execFile = () => {throw new Error('The unpromisified API must not execute');};
 const runFile = async (...args) => {
  calls.commands.push(args);
  if (failCommand) throw new Error('synthetic-sensitive-command-output');
  return {stdout:output,stderr:''};
 };
 const logger = {log:(...args) => calls.logs.push(args)};
 const modules = {
  'firebase-functions/v1':{storage:{object:()=>({onFinalize:handler=>handler})},logger},
  'firebase-admin/app':{initializeApp(){}},
  'firebase-admin/storage':{getStorage:()=>({bucket:()=>bucket})},
  'firebase-admin/database':{getDatabase:()=>({ref:key=>({set:async data=>calls.writes.push({key,data})})})},
  '@google-cloud/storage':{Storage:class {bucket(){return bucket;}}},
  'node:child_process':{execFile},
  'node:util':{promisify:fn=>{assert.equal(fn,execFile);return runFile;}},
  path,os:{tmpdir:()=>'/synthetic-tmp'},fs,
 };
 const exports = {};
 vm.runInNewContext(readFileSync(path.join(sample,'functions/index.js'),'utf8'),{
  exports,Buffer,require:name=>{assert.ok(Object.hasOwn(modules,name),'Unexpected module '+name);return modules[name];},
 },{filename:sample+'/functions/index.js',timeout:1000});
 return {handler:Object.values(exports)[0],calls};
}
for (const sample of ['convert-images','exif-images']) {
 test(sample+' ignores a non-image without storage or process effects',async()=>{
  const {handler,calls}=load(sample);
  await handler({name:'synthetic.txt',contentType:'text/plain',bucket:'synthetic'});
  assert.equal(calls.downloads.length,0);assert.equal(calls.commands.length,0);
 });
 test(sample+' contains a path-shaped object name and preserves its data contract',async()=>{
  const {handler,calls}=load(sample);
  await handler({name:'folder/../synthetic.png',contentType:'image/png',bucket:'synthetic'});
  assert.equal(calls.downloads[0].name,'folder/../synthetic.png');
  const command=calls.commands[0];
  assert.equal(command[2].shell,false);
  const input=sample==='convert-images'?command[1][0]:command[1][1];
  assert.match(input,/^\/synthetic-tmp\/firebase-(convert|exif)-fixture\/input\.png$/);
  assert.ok(!input.includes('..'));
  assert.equal(calls.cleanup.length,1);
  if(sample==='convert-images') {
   assert.equal(command[0],'convert');
   assert.equal(calls.uploads[0].destination,'folder/../synthetic.jpg');
  } else {
   assert.equal(command[0],'identify');
   assert.equal(calls.writes[0].data.Description,'synthetic-sensitive-tag');
  }
  assert.ok(!JSON.stringify(calls.logs).includes('synthetic-sensitive-tag'));
 });
 test(sample+' cleans up and exposes no command output on failure',async()=>{
  const {handler,calls}=load(sample,true);
  await assert.rejects(handler({name:'synthetic.png',contentType:'image/png',bucket:'synthetic'}),error=>{
   assert.ok(!error.message.includes('synthetic-sensitive-command-output'));
   assert.match(error.message,/failed at/);return true;
  });
  assert.equal(calls.cleanup.length,1);assert.equal(calls.uploads.length,0);assert.equal(calls.writes.length,0);
 });
}

test('EXIF metadata serialization preserves repeated quotes, slashes, Unicode and colons as data',async()=>{
 const description='First "quote", second "quote", back\\slash, café: end';
 const {handler,calls}=load('exif-images',false,'Image:\n  Format: PNG\n  Description: '+description+'\n  dotted.key: literal\n');
 await handler({name:'synthetic.png',contentType:'image/png',bucket:'synthetic'});
 assert.equal(calls.writes[0].data.Description,description);
 assert.equal(calls.writes[0].data['dotted*key'],'literal');
 assert.equal(calls.cleanup.length,1);
 assert.ok(!JSON.stringify(calls.logs).includes(description));
});
