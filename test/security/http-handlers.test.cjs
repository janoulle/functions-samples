const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');

// Functional SDK fixtures only. Hosted CI disables networking and receives
// no provider credentials; VM is not the containment boundary.
function loadAuth({status=200, failure=false}={}) {
 const calls={fetch:[],tokens:[],logs:[]};
 const logger={log:(...args)=>calls.logs.push(args),error:(...args)=>calls.logs.push(args)};
 const modules={
  'firebase-functions/v1':{https:{onRequest:handler=>handler},logger},
  cors:()=>((req,res,next)=>next()),
  'firebase-admin/app':{initializeApp(){},cert:()=>({})},
  'firebase-admin/auth':{getAuth:()=>({createCustomToken:async username=>{calls.tokens.push(username);return 'synthetic-response-token';}})},
  './service-account.json':{},
 };
 const exports={};
 vm.runInNewContext(readFileSync('username-password-auth/functions/index.js','utf8'),{
  exports,Buffer,process:{env:{GCLOUD_PROJECT:'synthetic'}},
  fetch:async(url,options)=>{calls.fetch.push({url,options});if(failure)throw Error('synthetic-sensitive-upstream-detail');return {status};},
  require:name=>{assert.ok(Object.hasOwn(modules,name),'Unexpected module '+name);return modules[name];},
 },{filename:'username-password-auth/functions/index.js',timeout:1000});
 return {handler:exports.auth,calls};
}
function response() {
 return {statusCode:null,body:null,contentType:null,headers:{},
  set(name,value){this.headers[name]=value;return this;},
  status(code){this.statusCode=code;return this;},
  sendStatus(code){this.statusCode=code;return this;},
  json(body){this.body=body;return this;},
  type(value){this.contentType=value;return this;},
  send(body){this.body=body;return this;},
 };
}
test('Demo auth keeps its fixed origin, encodes path input, and rejects redirects',async()=>{
 const {handler,calls}=loadAuth();const res=response();
 const username='../redirect-to?url=https://blocked.invalid/#';
 await handler({method:'POST',body:{username,password:'synthetic-password'}},res);
 const url=new URL(calls.fetch[0].url);
 assert.equal(url.origin,'https://httpbin.org');
 assert.equal(url.search,'');assert.equal(url.hash,'');
 assert.equal(url.pathname,'/basic-auth/'+encodeURIComponent(username)+'/Testing123');
 assert.equal(calls.fetch[0].options.redirect,'error');
 assert.equal(res.statusCode,200);assert.equal(res.body.token,'synthetic-response-token');
 const logs=JSON.stringify(calls.logs);
 for(const marker of [username,'synthetic-password','synthetic-response-token'])assert.ok(!logs.includes(marker));
});
test('Demo auth rejects invalid methods and body types before network or token operations',async()=>{
 for(const req of [{method:'GET',body:{}},{method:'POST'},{method:'POST',body:{username:{},password:'fixture'}},{method:'POST',body:{username:'fixture',password:[]}}]) {
  const {handler,calls}=loadAuth();const res=response();await handler(req,res);
  assert.equal(res.statusCode,req.method==='GET'?403:400);
  assert.equal(calls.fetch.length,0);assert.equal(calls.tokens.length,0);
 }
});
test('Demo auth preserves credential denial and contains async upstream errors',async()=>{
 for(const options of [{status:401},{status:502},{failure:true}]) {
  const {handler,calls}=loadAuth(options);const res=response();
  await handler({method:'POST',body:{username:'synthetic-user',password:'synthetic-password'}},res);
  assert.equal(res.statusCode,options.status===401?401:500);
  assert.equal(calls.tokens.length,0);
  const logs=JSON.stringify(calls.logs);
  for(const marker of ['synthetic-user','synthetic-password','synthetic-sensitive-upstream-detail'])assert.ok(!logs.includes(marker));
 }
});
function loadSheets() {
 const calls={logs:[],tokenRequests:0};
 const logger={log:(...args)=>calls.logs.push(args)};
 const functions={logger,https:{onRequest:handler=>handler},database:{ref:()=>({onCreate:handler=>handler})}};
 functions.runWith=()=>functions;
 class OAuth2Client {
  async getToken(){calls.tokenRequests++;throw Error('<svg>synthetic-sensitive-oauth-detail</svg>');}
  setCredentials(){}
  generateAuthUrl(){return 'https://synthetic.invalid/authorize';}
 }
 const modules={
  'firebase-functions/v1':{...functions,onInit:fn=>fn()},
  'firebase-functions/params':{defineString:name=>({value:()=>name==='WATCHEDPATHS_DATA_PATH'?'synthetic-data':'synthetic-sheet'}),defineSecret:()=>({value:()=> 'synthetic-placeholder'})},
  'firebase-admin/app':{initializeApp(){}},
  'firebase-admin/database':{getDatabase:()=>({ref:()=>({once:async()=>({val:()=>({refresh_token:'synthetic-placeholder'})})})})},
  'google-auth-library':{OAuth2Client},
  googleapis:{google:{sheets:()=>({spreadsheets:{values:{append:(request,callback)=>callback(Error('synthetic-sensitive-api-detail'))}}})}},
 };
 const exports={};
 vm.runInNewContext(readFileSync('google-sheet-sync/functions/index.js','utf8'),{
  exports,process:{env:{GCLOUD_PROJECT:'synthetic'}},
  require:name=>{assert.ok(Object.hasOwn(modules,name),'Unexpected module '+name);return modules[name];},
 },{filename:'google-sheet-sync/functions/index.js',timeout:1000});
 return {exports,calls};
}
test('OAuth callback returns plain text without provider details or reflected markup',async()=>{
 const {exports,calls}=loadSheets();const res=response();
 await exports.oauthcallback({query:{code:'synthetic-code'}},res);
 assert.equal(calls.tokenRequests,1);assert.equal(res.statusCode,400);
 assert.equal(res.contentType,'text/plain');assert.equal(res.body,'Authorization failed.');
 assert.equal(res.headers['Cache-Control'],'private, max-age=0, s-maxage=0');
 assert.ok(!JSON.stringify(calls.logs).includes('synthetic-sensitive-oauth-detail'));
});
test('Sheets update failures do not propagate credential-bearing provider errors',async()=>{
 const {exports,calls}=loadSheets();
 await assert.rejects(exports.appendrecordtospreadsheet({val:()=>({firstColumn:'one',secondColumn:'two',thirdColumn:'three'})},{params:{path:'synthetic-data',ITEM:'one'}}),
  error=>error.message==='The Sheets API request failed.');
 assert.ok(!JSON.stringify(calls.logs).includes('synthetic-sensitive-api-detail'));
});
test('Presence logging does not use database content as a format string',async()=>{
 const logs=[];const writes=[];
 const modules={
  'firebase-functions/v1':{logger:{log:(...args)=>logs.push(args)},database:{ref:()=>({onUpdate:handler=>handler})}},
  'firebase-admin/app':{initializeApp(){}},
  'firebase-admin/firestore':{getFirestore:()=>({doc:()=>({set:async data=>writes.push(data)})})},
 };
 const exports={};vm.runInNewContext(readFileSync('presence-firestore/functions/index.js','utf8'),{
  exports,require:name=>{assert.ok(Object.hasOwn(modules,name),'Unexpected module '+name);return modules[name];},
 },{filename:'presence-firestore/functions/index.js',timeout:1000});
 await exports.onUserStatusChanged({after:{val:()=>({last_changed:0,state:'online'}),ref:{once:async()=>({val:()=>'%s synthetic-untrusted-format'})}}},{params:{uid:'synthetic-user'}});
 assert.equal(writes.length,1);assert.equal(logs.length,1);
 assert.equal(JSON.stringify(logs[0][0]),'{"event":"presence-status-update"}');
});

test('The blocking-auth example accepts only the exact intended email domain',()=>{
 const exports={};
 class HttpsError extends Error {constructor(code,message){super(message);this.code=code;}}
 const modules={
  'firebase-functions/v1':{https:{HttpsError},auth:{user:()=>({beforeCreate:handler=>handler,beforeSignIn:handler=>handler})}},
  'firebase-admin/app':{initializeApp(){}},
  'firebase-admin/firestore':{getFirestore:()=>({})},
 };
 vm.runInNewContext(readFileSync('quickstarts/auth-blocking-functions/functions/index.js','utf8'),{
  exports,require:name=>{assert.ok(Object.hasOwn(modules,name));return modules[name];},
 },{filename:'quickstarts/auth-blocking-functions/functions/index.js',timeout:1000});
 for(const email of ['member@acme.com','Member@ACME.COM']) assert.doesNotThrow(()=>exports.validateNewUser({email},{}));
 for(const email of [undefined,123,'','@acme.com','acme.com@elsewhere.invalid','member@acme.com.attacker.invalid','member@evilacme.com','member@@acme.com']) {
  assert.throws(()=>exports.validateNewUser({email},{}),error=>error.code==='invalid-argument');
 }
});
