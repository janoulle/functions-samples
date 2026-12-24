const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
// Intentional fixed-source regression execution. VM provides SDK fixtures;
// the credential-free container with kernel networking disabled is containment.
function load(file,modules,extra={}) {
 const output={},module={exports:output};
 vm.runInNewContext(readFileSync(file,'utf8'),{
  exports:output,module,Buffer,process:{env:{GCLOUD_PROJECT:'synthetic'}},
  console:{log(){},error(){}},
  require:name=>{assert.ok(Object.hasOwn(modules,name),'Unexpected fixture module '+name);return modules[name];},
  ...extra,
 },{filename:file,timeout:1000});
 return module.exports;
}
function response() {
 return {statusCode:null,headers:{},body:null,jsonBody:null,
  status(code){this.statusCode=code;return this;},sendStatus(code){this.statusCode=code;return this;},
  send(value){this.body=value;return this;},json(value){this.jsonBody=value;return this;},
  type(value){this.headers.type=value;return this;},set(name,value){this.headers[name]=value;return this;},
  setHeader(name,value){this.headers[name.toLowerCase()]=value;},
 };
}
function authFixture(status=200,failure=false,tokenFailure=false) {
 const calls={requests:[],tokens:[],logs:[]};
 const modules={
  'firebase-functions':{https:{onRequest:fn=>fn}},
  cors:()=>((req,res,next)=>next()),
  'firebase-admin':{initializeApp(){},credential:{cert:()=>({})},auth:()=>({createCustomToken:async name=>{
   calls.tokens.push(name);if(tokenFailure)throw Error('synthetic-sensitive-token-error');return 'synthetic-response-token';
  }})},
  './service-account.json':{},
  request:(url,options,callback)=>{calls.requests.push({url,options});callback(failure?Error('synthetic-sensitive-upstream-error'):null,{statusCode:status},'synthetic-sensitive-response');},
 };
 const exports=load('username-password-auth/functions/index.js',modules,{console:{log:(...args)=>calls.logs.push(args),error:(...args)=>calls.logs.push(args)}});
 return {handler:exports.auth,calls};
}
test('Legacy demo auth preserves its fixed host and rejects redirect responses without logging credentials',async()=>{
 const {handler,calls}=authFixture();const res=response();const username='../outside?x=@example.invalid#fragment';
 await handler({method:'POST',body:{username,password:'synthetic-private-password'}},res);
 assert.equal(res.statusCode,200);assert.equal(res.jsonBody.token,'synthetic-response-token');
 assert.equal(calls.requests[0].url,'https://httpbin.org/basic-auth/'+encodeURIComponent(username)+'/Testing123');
 assert.equal(new URL(calls.requests[0].url).origin,'https://httpbin.org');
 assert.equal(calls.requests[0].options.followRedirect,false);
 assert.equal(calls.requests[0].options.followAllRedirects,false);assert.equal(calls.requests[0].options.maxRedirects,0);
 for(const value of [username,'synthetic-private-password','synthetic-sensitive-response','synthetic-response-token'])assert.ok(!JSON.stringify(calls.logs).includes(value));
 const redirect=authFixture(302),denied=response();await redirect.handler({method:'POST',body:{username:'fixture',password:'fixture'}},denied);assert.equal(denied.statusCode,500);assert.equal(redirect.calls.tokens.length,0);
});
test('Legacy auth validates method/body and contains asynchronous transport and token errors',async()=>{
 for(const body of [undefined,{}, {username:['fixture'],password:'x'},{username:'fixture',password:2}]) {
  const f=authFixture(),res=response();await f.handler({method:'POST',body},res);assert.equal(res.statusCode,400);assert.equal(f.calls.requests.length,0);
 }
 const method=authFixture(),forbidden=response();await method.handler({method:'GET'},forbidden);assert.equal(forbidden.statusCode,403);assert.equal(method.calls.requests.length,0);
 for(const options of [[401,false,false],[500,false,false],[200,true,false],[200,false,true]]) {
  const f=authFixture(...options),res=response();await f.handler({method:'POST',body:{username:'fixture',password:'fixture'}},res);
  assert.equal(res.statusCode,options[0]===401?401:500);assert.ok(!JSON.stringify(f.calls.logs).includes('synthetic-sensitive'));
 }
});
function sheetsFixture(tokenFailure=false) {
 const calls={logs:[],writes:[]};
 class OAuth2Client {async getToken(){throw Error('<img src=x onerror=alert(1)> synthetic-private-stack');}setCredentials(){}}
 const modules={
  'firebase-functions':{https:{onRequest:fn=>fn},config:()=>({googleapi:{client_id:'synthetic',client_secret:'synthetic',sheet_id:'synthetic'},watchedpaths:{data_path:'synthetic'}}),database:{ref:()=>({onCreate:fn=>fn})}},
  'firebase-admin':{initializeApp(){},database:()=>({ref:()=>({set:async value=>calls.writes.push(value),once:async()=>{if(tokenFailure)throw Error('synthetic-private-credential-error');return {val:()=>({refresh_token:'synthetic'})};}})})},
  'google-auth-library':{OAuth2Client},
  googleapis:{google:{sheets:()=>({spreadsheets:{values:{append:(request,callback)=>callback(Error('synthetic-private-provider-error'))}}})}},
 };
 return {exports:load('google-sheet-sync/functions/index.js',modules,{console:{log:(...args)=>calls.logs.push(args)}}),calls};
}
test('Legacy OAuth responses are plain text, generic and not cached',async()=>{
 const f=sheetsFixture(),res=response();await f.exports.oauthcallback({query:{code:'synthetic'}},res);
 assert.equal(res.statusCode,400);assert.equal(res.headers.type,'text/plain');assert.equal(res.body,'Authorization failed.');
 assert.equal(res.headers['Cache-Control'],'private, max-age=0, s-maxage=0');assert.equal(f.calls.writes.length,0);
});
test('Legacy spreadsheet updates reject both credential and API failures without exposing provider details',async()=>{
 for(const tokenFailure of [false,true]) {
  const f=sheetsFixture(tokenFailure);
  await assert.rejects(f.exports.appendrecordtospreadsheet({val:()=>({firstColumn:1,secondColumn:2,thirdColumn:3})}),error=>error.message==='Spreadsheet update failed.');
  assert.ok(!JSON.stringify(f.calls.logs).includes('synthetic-private'));
 }
});
test('Legacy presence diagnostics do not use database data as the log format',async()=>{
 const logs=[],writes=[];
 const exports=load('presence-firestore/functions/index.js',{
  'firebase-functions':{database:{ref:()=>({onUpdate:fn=>fn})}},
  'firebase-admin':{initializeApp(){},firestore:()=>({doc:()=>({set:async value=>writes.push(value)})})},
 },{console:{log:(...args)=>logs.push(args)}});
 await exports.onUserStatusChanged({after:{val:()=>({last_changed:0,state:'online'}),ref:{once:async()=>({val:()=>'%s synthetic-private-presence'})}}},{params:{uid:'synthetic'}});
 assert.equal(writes.length,1);assert.equal(JSON.stringify(logs[0][0]),'{"event":"presence-status-update"}');
 assert.ok(!JSON.stringify(logs).includes('synthetic-private-presence'));
});
test('Legacy date formatter returns query data as plain text and rejects non-string formats',()=>{
 const logs=[];
 const exports=load('quickstarts/time-server/functions/index.js',{
  'firebase-functions':{https:{onRequest:fn=>fn}},cors:()=>((req,res,next)=>next()),
  moment:()=>({format:value=>value||'synthetic-date'}),
 },{console:{log:(...args)=>logs.push(args)}});
 const payload='<img src=x onerror=syntheticInjection=true>',res=response();
 exports.date({method:'GET',query:{format:payload},body:{}},res);
 assert.equal(res.statusCode,200);assert.equal(res.headers['content-type'],'text/plain; charset=utf-8');assert.equal(res.headers['x-content-type-options'],'nosniff');assert.equal(res.body,payload);
 assert.ok(!JSON.stringify(logs).includes(payload));
 const denied=response();exports.date({method:'GET',query:{format:[]},body:{}},denied);assert.equal(denied.statusCode,400);
 const normal=response();exports.date({method:'GET',query:{},body:undefined},normal);assert.equal(normal.body,'synthetic-date');
});
function exifFixture(failure=false) {
 const calls={downloads:[],commands:[],writes:[],cleanup:[],logs:[]};
 const description='First "quote", second "quote", back\\slash, café: end';
 const execFile=()=>{throw Error('Unexpected unpromisified execution');};
 const modules={
  'firebase-functions':{storage:{object:()=>({onFinalize:fn=>fn})}},
  fs:{unlinkSync:path=>calls.cleanup.push(path)},
  crypto:{randomBytes:()=>({toString:()=> '01'.repeat(20)})},
  path:require('node:path'),os:{tmpdir:()=>'/synthetic-temp'},
  'firebase-admin':{initializeApp(){},database:()=>({ref:key=>({set:async value=>calls.writes.push({key,value})})})},
  '@google-cloud/storage':()=>({bucket:()=>({file:name=>({download:async options=>calls.downloads.push({name,options})})})}),
  util:{promisify:fn=>{assert.equal(fn,execFile);return async(...args)=>{calls.commands.push(args);if(failure)throw Error('synthetic-private-command-output');return {stdout:'Image:\n  Format: PNG\n  Description: '+description+'\n  dotted.key: literal\n',stderr:''};};}},
  child_process:{execFile},
 };
 return {handler:load('exif-images/functions/index.js',modules,{console:{log:(...args)=>calls.logs.push(args)}}).metadata,calls,description};
}
test('Legacy EXIF processing keeps literal cloud keys and safely encodes all metadata quotes and slashes',async()=>{
 const f=exifFixture();const name='folder/../synthetic.image.png';await f.handler({name,contentType:'image/png',bucket:'synthetic'});
 assert.equal(f.calls.downloads[0].name,name);assert.equal(f.calls.writes[0].key,name.replace(/\./g,'*'));
 assert.equal(f.calls.writes[0].value.Description,f.description);assert.equal(f.calls.writes[0].value['dotted*key'],'literal');
 assert.equal(f.calls.commands[0][0],'identify');assert.equal(f.calls.commands[0][2].shell,false);
 assert.equal(f.calls.commands[0][2].maxBuffer,4*1024*1024);assert.equal(f.calls.commands[0][2].timeout,30000);
 assert.equal(f.calls.cleanup.length,1);assert.ok(!JSON.stringify(f.calls.logs).includes(f.description));
});
test('Legacy EXIF failures clean temporary files and expose no native output; non-images have no effects',async()=>{
 const f=exifFixture(true);await assert.rejects(f.handler({name:'synthetic.png',contentType:'image/png',bucket:'synthetic'}),error=>error.message==='Image metadata processing failed.');
 assert.equal(f.calls.cleanup.length,1);assert.ok(!JSON.stringify(f.calls.logs).includes('synthetic-private-command-output'));
 for(const contentType of ['text/plain',undefined]) {
  const other=exifFixture();await other.handler({name:'synthetic.txt',contentType,bucket:'synthetic'});
  assert.equal(other.calls.commands.length,0);assert.equal(other.calls.downloads.length,0);assert.equal(other.calls.cleanup.length,0);
 }
});
