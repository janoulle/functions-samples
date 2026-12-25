import http from 'node:http';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(resolve('tooling/browser/package.json'));
const {firefox}=require('playwright');
const origin='https://synthetic.invalid',root=resolve('.');
const payload='<img src=x onerror="window.syntheticInjection=true">Synthetic café';
const fixtureHtml=source=>source.replace(/<script\b[^>]*src=["'](?:https?:|\/\/|\/__\/firebase\/)[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*href=["']https?:[^>]*>/gi,'');
for(const [layout,viewport] of Object.entries({desktop:{width:1280,height:1000},mobile:{width:390,height:844}})) {
 for(const sample of ['image-maker','exif-images']) {
  test(sample+' actual legacy page: '+layout,{timeout:90000},async t=>{
   await mkdir('test-results',{recursive:true});
   const browser=await firefox.launch({headless:true});t.after(()=>browser.close());
   const context=await browser.newContext({viewport,serviceWorkers:'block'});
   const errors=[],warnings=[],blocked=[],requests=[];
   await context.addInitScript(()=>{
    const auth={currentUser:null,onAuthStateChanged(fn){window.authState=fn;fn(null);},signInAnonymously(){auth.currentUser={uid:'synthetic'};window.authState(auth.currentUser);return Promise.resolve();}};
    window.firebase={auth:()=>auth,
     storage:()=>({ref:path=>({put:()=>new Promise(resolve=>{
      window.exifPath=path;
      window.exifUploadDone=()=>resolve({ref:{getDownloadURL:async()=>window.exifNextUrl||'https://synthetic.invalid/fixture.png'}});
     })})}),
     database:()=>({ref:path=>({off(){window.exifListenerStopped=true;},on(event,fn){window.exifMetadataHandler=fn;window.exifKey=path;}})})
    };
   });
   await context.routeWebSocket('**/*',socket=>socket.close());
   await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin){blocked.push(url.origin);return route.abort('blockedbyclient');}
    if(url.pathname.startsWith('/api/')) {
     requests.push(url.pathname);
     return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="blue"/></svg>'});
    }
    const relative=url.pathname.slice(1)||'index.html';
    const file=resolve(root,sample,'public',relative);assert.ok(file.startsWith(resolve(root,sample,'public')+'/'));
    let body=await readFile(file);
    if(relative==='index.html')body=fixtureHtml(body.toString());
    return route.fulfill({contentType:{'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png'}[extname(relative)]||'application/octet-stream',body});
   });
   const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
   page.on('console',message=>{if(message.type()==='error')errors.push(message.text());if(message.type()==='warning')warnings.push(message.text());});
   await page.goto(origin+'/index.html');assert.equal(new URL(page.url()).origin,origin);
   assert.ok((await page.locator('body').innerText()).trim().length>10);assert.equal(await page.locator('nextjs-portal,vite-error-overlay').count(),0);
   if(sample==='image-maker') {
    assert.match(await page.title(),/Image Maker/i);
    while(await page.locator('.raySection').count()<8)await page.getByRole('button',{name:'Add New Tracer',exact:true}).click();
    assert.equal(await page.getByRole('button',{name:'Add New Tracer',exact:true}).isDisabled(),true);
    await page.evaluate(()=>addTracer());assert.equal(await page.locator('.raySection').count(),8);
    await page.getByText('Remove Last Tracer',{exact:true}).click();assert.equal(await page.getByRole('button',{name:'Add New Tracer',exact:true}).isDisabled(),false);
    await page.evaluate(()=>generateTracers());await page.waitForFunction(()=>document.querySelector('#ray-png img')?.naturalWidth===80);
    const count=requests.length;await page.locator('#sampleSeries').fill('not JSON');await page.evaluate(()=>generateSparkChart());
    assert.ok((await page.locator('#spark-png').innerText()).includes('4,096'));assert.equal(requests.length,count);
    await page.locator('#sampleSeries').fill('[0,2,4]');await page.evaluate(()=>generateSparkChart());await page.waitForFunction(()=>document.querySelector('#spark-png img')?.naturalWidth===80);
    await page.evaluate(()=>generateClock());await page.waitForFunction(()=>document.querySelector('#clock-png img')?.naturalWidth===80);
    assert.equal(await page.locator('#clock-png .loading').count(),0);
    assert.equal(await page.evaluate(()=>{try{updateImage('clock','https://external.invalid/unsafe');return false;}catch{return true;}}),true);
   } else {
    assert.equal(await page.title(),'Image Metadata Extractor');
    await page.waitForFunction(()=>!!window.demo&&!document.querySelector('#demo-file').disabled);
    const filename='<img src=x onerror=syntheticInjection=true>.png';
    await page.locator('#demo-file').setInputFiles({name:filename,mimeType:'image/png',buffer:Buffer.from('synthetic bytes')});
    assert.equal(await page.locator('#demo-file').isDisabled(),true);await page.evaluate(()=>window.exifUploadDone());
    await page.waitForFunction(()=>document.querySelector('#demo-link a')&&!document.querySelector('#demo-file').disabled);
    assert.ok((await page.locator('#demo-link a').innerText()).endsWith('/'+filename));assert.equal(await page.locator('#demo-link a').getAttribute('href'),origin+'/fixture.png');
    await page.evaluate(value=>window.exifMetadataHandler({val:()=>({description:value})}),payload);
    assert.ok((await page.locator('#demo-metadata').innerText()).includes('Synthetic café'));assert.equal(await page.locator('#demo-link img,#demo-metadata img').count(),0);
    assert.equal(await page.evaluate(()=>window.exifKey),await page.evaluate(()=>window.exifPath.replace(/\./g,'*')));
    await page.screenshot({path:'test-results/exif-text-'+layout+'.png',fullPage:true});
    await page.evaluate(()=>{window.exifNextUrl='javascript:window.syntheticInjection=true';});
    await page.locator('#demo-file').setInputFiles({name:'rejected.png',mimeType:'image/png',buffer:Buffer.from('synthetic bytes')});
    assert.equal(await page.locator('#demo-file').isDisabled(),true);assert.equal(await page.evaluate(()=>window.exifListenerStopped),true);
    await page.evaluate(()=>window.exifUploadDone());
    await page.waitForFunction(()=>document.querySelector('#demo-link').textContent==='Upload failed. Please try again.'&&!document.querySelector('#demo-file').disabled);
    assert.equal(await page.locator('#demo-link a').count(),0);assert.deepEqual(errors,['Upload failed.']);errors.length=0;
    await page.evaluate(()=>{window.exifNextUrl='https://synthetic.invalid/fixture.png';});
    await page.locator('#demo-file').setInputFiles({name:'recovered.png',mimeType:'image/png',buffer:Buffer.from('synthetic bytes')});
    await page.evaluate(()=>window.exifUploadDone());await page.waitForFunction(()=>document.querySelector('#demo-link a')&&!document.querySelector('#demo-file').disabled);
    assert.ok((await page.locator('#demo-link a').innerText()).endsWith('/recovered.png'));
    const heading=await page.locator('h3').evaluate(el=>({right:el.getBoundingClientRect().right,width:innerWidth}));assert.ok(heading.right<=heading.width);
   }
   assert.equal(await page.evaluate(()=>!!window.syntheticInjection),false);assert.deepEqual(errors,[]);assert.deepEqual(warnings,[]);assert.deepEqual(blocked,[]);
   const width=await page.locator('.mdl-layout__content').evaluate(el=>({scroll:el.scrollWidth,client:el.clientWidth}));assert.ok(width.scroll<=width.client+1);
   await page.locator('.mdl-layout__content').evaluate(el=>{el.scrollTop=0;});await page.screenshot({path:'test-results/'+sample+'-'+layout+'.png',fullPage:true});
   t.diagnostic('Actual tracked HTML/JS and local styles; Firebase and image transports are synthetic. No real photo, account, native image processing or deployment.');
  });
 }
}

for(const [layout,viewport] of Object.entries({desktop:{width:1280,height:1000},mobile:{width:390,height:844}})) {
 test('date response MIME prevents browser markup execution: '+layout,{timeout:90000},async t=>{
  const browser=await firefox.launch({headless:true});t.after(()=>browser.close());
  const context=await browser.newContext({viewport,serviceWorkers:'block'});
  await context.routeWebSocket('**/*',socket=>socket.close());
  const value='<svg onload="window.dateInjected=true"></svg>synthetic date';
  const modules={'firebase-functions':{https:{onRequest:fn=>fn}},cors:()=>((req,res,next)=>next()),moment:()=>({format:()=>value})};
  const exports={};
  vm.runInNewContext(await readFile('quickstarts/time-server/functions/index.js','utf8'),{
   exports,console:{log(){}},require:name=>{assert.ok(Object.hasOwn(modules,name));return modules[name];},
  },{filename:'quickstarts/time-server/functions/index.js',timeout:1000});
  const errors=[];
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());assert.equal(url.origin,origin);
   if(url.pathname==='/baseline')return route.fulfill({contentType:'text/html',body:value});
   const response={statusCode:200,headers:{},body:null,
    setHeader(name,value){this.headers[name.toLowerCase()]=value;},
    status(code){this.statusCode=code;return this;},
    send(body){this.body=body;return this;},
   };
   exports.date({method:'GET',query:{format:'['+value+']'},body:{}},response);
   await route.fulfill({status:response.statusCode,headers:response.headers,body:response.body});
  });
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
  await page.goto(origin+'/baseline');await page.waitForFunction(()=>window.dateInjected===true);
  await page.goto(origin+'/date?format=synthetic');assert.equal(await page.locator('svg').count(),0);
  assert.notEqual(await page.evaluate(()=>window.dateInjected),true);
  assert.equal(await page.locator('body').innerText(),value);assert.deepEqual(errors,[]);
  await page.screenshot({path:'test-results/date-plain-text-'+layout+'.png',fullPage:true});
  t.diagnostic('Actual date handler; formatter/CORS transport mocked. A synthetic HTML positive control executes, while the same value stays plain text with the real handler headers.');
 });
}

for(const [layout,viewport] of Object.entries({desktop:{width:1280,height:1000},mobile:{width:390,height:844}})) {
 test('authorized greeting is plain text in a real browser: '+layout,{timeout:90000},async t=>{
  await mkdir('test-results',{recursive:true});
  const browser=await firefox.launch({headless:true});t.after(()=>browser.close());
  const context=await browser.newContext({viewport,serviceWorkers:'block'});
  await context.routeWebSocket('**/*',socket=>socket.close());
  const name='<svg onload="window.greetingInjected=true"></svg>synthetic greeting';
  const app={middleware:[],routes:{},use(fn){this.middleware.push(fn);},get(path,fn){this.routes[path]=fn;}};
  const modules={
   'firebase-functions':{https:{onRequest:fn=>fn}},
   'firebase-admin':{initializeApp(){},auth:()=>({verifyIdToken:async()=>({uid:'synthetic',name})})},
   express:()=>app,'cookie-parser':()=>((req,res,next)=>next()),
  };
  const exports={};
  vm.runInNewContext(await readFile('authorized-https-endpoint/functions/index.js','utf8'),{
   exports,console:{log(){},error(){}},require:name=>{assert.ok(Object.hasOwn(modules,name));return modules[name];},
  },{filename:'authorized-https-endpoint/functions/index.js',timeout:1000});
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());assert.equal(url.origin,origin);
   if(url.pathname==='/baseline')return route.fulfill({contentType:'text/html',body:name});
   const req={headers:{authorization:'Bearer synthetic'}};
   const response={statusCode:200,headers:{},body:null,
    setHeader(name,value){this.headers[name.toLowerCase()]=value;},
    status(code){this.statusCode=code;return this;},send(body){this.body=body;return this;},
   };
   await app.middleware[app.middleware.length-1](req,response,()=>app.routes['/hello'](req,response));
   await route.fulfill({status:response.statusCode,headers:response.headers,body:response.body});
  });
  const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(origin+'/baseline');await page.waitForFunction(()=>window.greetingInjected===true);
  await page.goto(origin+'/hello');assert.equal(await page.locator('svg').count(),0);
  assert.notEqual(await page.evaluate(()=>window.greetingInjected),true);
  assert.equal(await page.locator('body').innerText(),'Hello '+name);assert.deepEqual(errors,[]);
  await page.screenshot({path:'test-results/authorized-plain-text-'+layout+'.png',fullPage:true});
  t.diagnostic('Actual authorization middleware and greeting; Firebase/Express transport mocked. HTML control executes; actual response headers preserve the same user name as text.');
 });
}

async function publicClockServers(t) {
 const actualCors=require('cors');
 const app={middleware:[],routes:{},use(fn){this.middleware.push(fn);},get(path,fn){this.routes[path]=fn;}};
 const modules={'firebase-functions':{https:{onRequest:fn=>fn}},express:()=>app,cors:actualCors,moment:()=>({format:()=> 'synthetic-public-date'})};
 const handlers={};
 for(const [name,file] of [['date','quickstarts/time-server/functions/index.js'],['bongs','quickstarts/big-ben/functions/index.js']]) {
  const exports={};
  vm.runInNewContext(await readFile(file,'utf8'),{
   exports,console:{log(){}},require:name=>{assert.ok(Object.hasOwn(modules,name));return modules[name];},
  },{filename:file,timeout:1000});
  handlers[name]=name==='date'?exports.date:exports.app;
 }
 const transport=res=>{
  res.status=code=>{res.statusCode=code;return res;};
  res.set=(name,value)=>{res.setHeader(name,value);return res;};
  res.send=body=>{res.end(String(body));return res;};
  res.json=body=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(body));return res;};
  return res;
 };
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://fixture.invalid');req.query=Object.fromEntries(url.searchParams);req.body=undefined;transport(res);
  if(url.pathname==='/date')return handlers.date(req,res);
  if(url.pathname==='/api')return app.middleware[0](req,res,()=>app.routes['/api'](req,res));
  res.statusCode=404;res.end('Not found');
 });
 const client=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Public clock policy</title><p>Credential-free clock client</p>');});
 for(const item of [server,client]) {
  await new Promise((resolve,reject)=>{item.once('error',reject);item.listen(0,'127.0.0.1',resolve);});
  t.after(async()=>{item.closeAllConnections();await new Promise(resolve=>item.close(resolve));});
 }
 return {clockOrigin:'http://127.0.0.1:'+server.address().port,clientOrigin:'http://127.0.0.1:'+client.address().port};
}
for(const [layout,viewport] of Object.entries({desktop:{width:1280,height:1000},mobile:{width:390,height:844}})) {
 test('public clock CORS allows anonymous reads and rejects credentialed browser reads: '+layout,{timeout:90000},async t=>{
  const {clockOrigin,clientOrigin}=await publicClockServers(t);
  const browser=await firefox.launch({headless:true});t.after(()=>browser.close());
  const context=await browser.newContext({viewport,serviceWorkers:'block'}),unexpected=[],errors=[],messages=[];
  await context.routeWebSocket('**/*',socket=>socket.close());
  await context.route('**/*',route=>{
   if(![clockOrigin,clientOrigin].includes(new URL(route.request().url()).origin)){unexpected.push('unexpected origin');return route.abort('blockedbyclient');}
   return route.continue();
  });
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(['error','warning'].includes(message.type()))messages.push(message.text());});
  await page.goto(clientOrigin);
  const paths=['/date?format=synthetic','/api'];
  for(const path of paths) {
   const direct=await fetch(clockOrigin+path,{headers:{Origin:clientOrigin}});
   assert.equal(direct.status,200);assert.equal(direct.headers.get('access-control-allow-origin'),'*');
   assert.equal(direct.headers.get('access-control-allow-credentials'),null);
  }
  const result=await page.evaluate(async({origin,paths})=>{
   const rows=[];
   for(const path of paths) {
    const response=await fetch(origin+path,{credentials:'omit'});
    rows.push({status:response.status,body:await response.text()});
   }
   return rows;
  },{origin:clockOrigin,paths});
  assert.deepEqual(result.map(r=>r.status),[200,200]);assert.equal(result[0].body,'synthetic-public-date');
  assert.match(JSON.parse(result[1].body).bongs,/^(BONG ){1,12}$/);
  const rejected=await page.evaluate(async({origin,paths})=>{
   const rows=[];
   for(const path of paths) {
    try{await fetch(origin+path,{credentials:'include'});rows.push(false);}
    catch{rows.push(true);}
   }
   return rows;
  },{origin:clockOrigin,paths});
  assert.deepEqual(rejected,[true,true]);
  for(const path of paths)assert.equal((await fetch(clockOrigin+path)).status,200);
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  assert.ok(messages.every(value=>value.includes(clockOrigin)&&/Cross-Origin Request Blocked/.test(value)&&/Credential.*not supported|credentials/i.test(value)));
  t.diagnostic('Real cors 2.8.6 and actual clock handlers across two loopback origins inside the network-disabled hosted container. Firebase/Express transport and date formatting are fixtures; no deployed service or credential was used.');
 });
}


// Actual authorization source and page, using the same fixed-source fixtures as
// the existing regressions. HTTP and Firefox enforce the real origin boundary;
// Firebase/Express/cookie-parser are synthetic and no provider is contacted.
async function authorizedGreetingServers(t) {
 const app={middleware:[],routes:{},use(fn){this.middleware.push(fn);},get(path,fn){this.routes[path]=fn;}};
 const verified=[];
 const modules={
  'firebase-functions':{https:{onRequest:fn=>fn}},
  'firebase-admin':{initializeApp(){},auth:()=>({verifyIdToken:async token=>{
   verified.push(token);
   if(token!=='synthetic-authorized-token')throw Error('Synthetic invalid token');
   return {uid:'synthetic',name:'Synthetic User'};
  }})},
  express:()=>app,
  'cookie-parser':()=>((req,res,next)=>{
   const value=(req.headers.cookie||'').split(';').map(part=>part.trim()).find(part=>part.startsWith('__session='));
   req.cookies=value?{__session:value.slice('__session='.length)}:{};
   return next();
  }),
 };
 const exports={};
 vm.runInNewContext(await readFile('authorized-https-endpoint/functions/index.js','utf8'),{
  exports,console:{log(){},error(){}},require:name=>{assert.ok(Object.hasOwn(modules,name),'Unexpected fixture module '+name);return modules[name];},
 },{filename:'authorized-https-endpoint/functions/index.js',timeout:1000});
 assert.equal(exports.app,app);
 const server=http.createServer(async(req,res)=>{
  try {
   const url=new URL(req.url,'http://fixture.invalid');
   if(['/', '/main.js','/main.css','/firebase-logo.png'].includes(url.pathname)) {
    const name=url.pathname==='/'?'index.html':url.pathname.slice(1);
    let body=await readFile(resolve(root,'authorized-https-endpoint/public',name));
    if(name==='index.html')body=fixtureHtml(body.toString());
    res.setHeader('Content-Type',{'index.html':'text/html','main.js':'application/javascript','main.css':'text/css','firebase-logo.png':'image/png'}[name]);
    res.end(body);return;
   }
   if(url.pathname==='/public-control') {
    // Public, fixed-value positive control: Firefox can read a different
    // origin when that response explicitly grants anonymous read access.
    res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Content-Type','text/plain');res.end('Synthetic public control');return;
   }
   res.status=code=>{res.statusCode=code;return res;};
   res.send=body=>{res.end(String(body));return res;};
   let index=0;
   const next=()=>{
    const middleware=app.middleware[index++];
    if(middleware)return middleware(req,res,next);
    if(req.method==='GET'&&url.pathname==='/hello')return app.routes['/hello'](req,res);
    return res.status(404).send('Not found');
   };
   await next();
  } catch {
   res.statusCode=500;res.end('Synthetic transport failure');
  }
 });
 const other=http.createServer((req,res)=>{
  res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Other origin</title><h1>Other origin</h1>');
 });
 for(const item of [server,other]) {
  await new Promise((resolve,reject)=>{item.once('error',reject);item.listen(0,'127.0.0.1',resolve);});
  t.after(async()=>{item.closeAllConnections();await new Promise(resolve=>item.close(resolve));});
 }
 return {appOrigin:'http://127.0.0.1:'+server.address().port,otherOrigin:'http://127.0.0.1:'+other.address().port,verified};
}
async function authorizedBrowserContext(t,viewport,origins) {
 const browser=await firefox.launch({headless:true});t.after(()=>browser.close());
 const context=await browser.newContext({viewport,serviceWorkers:'block'}),unexpected=[];
 await context.routeWebSocket('**/*',socket=>socket.close());
 await context.route('**/*',route=>{
  if(!origins.includes(new URL(route.request().url()).origin)){unexpected.push('Unexpected origin');return route.abort('blockedbyclient');}
  return route.continue();
 });
 return {context,unexpected};
}
for(const [layout,viewport] of Object.entries({desktop:{width:1280,height:1000},mobile:{width:390,height:844}})) {
 test('authorized page preserves both same-origin sign-in methods and sign-out: '+layout,{timeout:90000},async t=>{
  await mkdir('test-results',{recursive:true});
  const {appOrigin,otherOrigin,verified}=await authorizedGreetingServers(t);
  const {context,unexpected}=await authorizedBrowserContext(t,viewport,[appOrigin,otherOrigin]);
  await context.addInitScript(()=>{
   let listener;
   const user={uid:'synthetic',getIdToken:async()=> 'synthetic-authorized-token'};
   const auth={currentUser:null,
    onAuthStateChanged(fn){listener=fn;fn(null);},
    async signInWithPopup(){auth.currentUser=user;listener(user);},
    async signOut(){auth.currentUser=null;listener(null);},
   };
   const authFunction=()=>auth;authFunction.GoogleAuthProvider=class {};
   window.firebase={auth:authFunction};
  });
  const page=await context.newPage(),errors=[],warnings=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());if(message.type()==='warning')warnings.push(message.text());});
  await page.goto(appOrigin+'/');assert.equal(new URL(page.url()).origin,appOrigin);
  assert.equal(await page.title(),'Welcome email demo');
  assert.ok((await page.locator('body').innerText()).includes('Authorized HTTP Function demo'));
  assert.equal(await page.locator('nextjs-portal,vite-error-overlay').count(),0);
  assert.equal(await page.locator('#demo-signed-out-card').isVisible(),true);
  assert.equal(await page.locator('#demo-signed-in-card').isVisible(),false);
  await page.getByRole('button',{name:/Sign in with Google/}).click();
  await page.waitForFunction(()=>document.querySelector('#demo-response').textContent==='Hello Synthetic User'&&document.querySelector('#demo-response-cookie').textContent==='Hello Synthetic User');
  assert.equal(await page.locator('#demo-signed-in-card').isVisible(),true);
  assert.equal(await page.locator('#demo-signed-out-card').isVisible(),false);
  assert.equal(await page.locator('#demo-url').innerText(),appOrigin+'/hello');
  assert.equal(await page.locator('#demo-url-cookie').innerText(),appOrigin+'/hello');
  assert.equal(verified.length,2);
  const dimensions=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth}));
  assert.ok(dimensions.document<=dimensions.viewport+1,'The signed-in page must not scroll horizontally.');
  await page.screenshot({path:'test-results/authorized-same-origin-'+layout+'.png',fullPage:true});
  await page.getByRole('button',{name:'Sign out',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#demo-signed-out-card').style.display==='block');
  assert.equal(await page.locator('#demo-signed-in-card').isVisible(),false);
  assert.equal((await context.request.get(appOrigin+'/hello')).status(),403);
  assert.deepEqual(errors,[]);assert.deepEqual(warnings,[]);assert.deepEqual(unexpected,[]);
  t.diagnostic('Actual index.html/main.js/main.css and authorization handler; sign-in, both real HTTP transports, and sign-out exercised. Firebase SDK and Express/cookie parsing are fixtures; remote theme/SDK scripts are omitted. Functional origin regression, not production authentication or full theme visual QA.');
 });
 test('another browser origin cannot read the authorized greeting: '+layout,{timeout:90000},async t=>{
  const {appOrigin,otherOrigin,verified}=await authorizedGreetingServers(t);
  const {context,unexpected}=await authorizedBrowserContext(t,viewport,[appOrigin,otherOrigin]);
  await context.addCookies([{name:'__session',value:'synthetic-authorized-token',url:appOrigin}]);
  const page=await context.newPage(),errors=[],messages=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(['error','warning'].includes(message.type()))messages.push(message.text());});
  await page.goto(otherOrigin);assert.equal(await page.title(),'Other origin');
  const positive=await page.evaluate(async api=>{const r=await fetch(api+'/public-control',{credentials:'omit'});return {status:r.status,body:await r.text()};},appOrigin);
  assert.deepEqual(positive,{status:200,body:'Synthetic public control'});
  const direct=await fetch(appOrigin+'/hello',{headers:{Origin:otherOrigin,Authorization:'Bearer synthetic-authorized-token'}});
  assert.equal(direct.status,200);assert.equal(await direct.text(),'Hello Synthetic User');
  assert.equal(direct.headers.get('access-control-allow-origin'),null);
  assert.equal(direct.headers.get('access-control-allow-credentials'),null);
  const rejected=await page.evaluate(async api=>{
   const rows=[];
   for(const options of [{credentials:'include'},{credentials:'omit',headers:{Authorization:'Bearer synthetic-authorized-token'}}]) {
    try{await fetch(api+'/hello',options);rows.push(false);}catch{rows.push(true);}
   }
   return rows;
  },appOrigin);
  assert.deepEqual(rejected,[true,true]);assert.ok(verified.length>=2);
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  assert.ok(messages.length>=2);
  assert.ok(messages.every(value=>value.includes(appOrigin)&&/Cross-Origin Request Blocked/.test(value)&&/Access-Control-Allow-Origin|CORS/i.test(value)));
  t.diagnostic('Firefox enforces missing CORS grants for a credentialed cookie read and a Bearer-token preflight across two loopback origins. A fixed anonymous-read control succeeds. Direct authenticated non-browser access still works; CORS does not stop requests or replace authentication.');
 });
}


// Hosting routing is modeled from the tracked configuration. Provider SDKs,
// credentials and HTTP-bin transport are fixtures; the browser and HTTP are real.
async function usernameAuthServers(t) {
 const calls={requests:[],tokens:[],logs:[]};
 const modules={
  'firebase-functions':{https:{onRequest:fn=>fn}},
  'firebase-admin':{initializeApp(){},credential:{cert:()=>({})},auth:()=>({createCustomToken:async name=>{
   calls.tokens.push(name);return 'synthetic-custom-token';
  }})},
  './service-account.json':{},
  request:(url,options,callback)=>{
   assert.equal(new URL(url).origin,'https://httpbin.org');
   assert.equal(options.followRedirect,false);assert.equal(options.followAllRedirects,false);
   calls.requests.push({url,options});
   callback(null,{statusCode:options.auth.pass==='synthetic-right-password'?200:401},'Synthetic response');
  },
 };
 const exports={};
 vm.runInNewContext(await readFile('username-password-auth/functions/index.js','utf8'),{
  exports,process:{env:{GCLOUD_PROJECT:'synthetic'}},
  console:{log:(...args)=>calls.logs.push(args),error:(...args)=>calls.logs.push(args)},
  require:name=>{assert.ok(Object.hasOwn(modules,name),'Unexpected fixture module '+name);return modules[name];},
 },{filename:'username-password-auth/functions/index.js',timeout:1000});
 const config=JSON.parse(await readFile('username-password-auth/firebase.json','utf8'));
 assert.equal(config.hosting.public,'public');
 const rewrite=config.hosting.rewrites.find(rule=>rule.source==='/auth');
 assert.equal(rewrite?.function,'auth');
 const server=http.createServer(async(req,res)=>{
  try {
   const url=new URL(req.url,'http://fixture.invalid');
   if(['/', '/main.js','/main.css','/firebase-logo.png'].includes(url.pathname)) {
    const name=url.pathname==='/'?'index.html':url.pathname.slice(1);
    let body=await readFile(resolve(root,'username-password-auth/public',name));
    if(name==='index.html')body=fixtureHtml(body.toString());
    res.setHeader('Content-Type',{'index.html':'text/html','main.js':'application/javascript','main.css':'text/css','firebase-logo.png':'image/png'}[name]);
    res.end(body);return;
   }
   if(url.pathname==='/public-control') {
    res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Content-Type','text/plain');
    res.end('Synthetic public control');return;
   }
   if(url.pathname!==rewrite.source){res.statusCode=404;res.end('Not found');return;}
   let body='';for await(const chunk of req){body+=chunk;if(body.length>4096)throw Error('Synthetic body too large');}
   req.body=body?JSON.parse(body):undefined;
   res.status=code=>{res.statusCode=code;return res;};
   res.sendStatus=code=>{res.statusCode=code;res.end(String(code));return res;};
   res.json=value=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value));return res;};
   await exports.auth(req,res);
  } catch {
   res.statusCode=400;res.end('Synthetic invalid request');
  }
 });
 const other=http.createServer((req,res)=>{
  res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Other origin</title><h1>Other origin</h1>');
 });
 for(const item of [server,other]) {
  await new Promise((resolve,reject)=>{item.once('error',reject);item.listen(0,'127.0.0.1',resolve);});
  t.after(async()=>{item.closeAllConnections();await new Promise(resolve=>item.close(resolve));});
 }
 return {appOrigin:'http://127.0.0.1:'+server.address().port,otherOrigin:'http://127.0.0.1:'+other.address().port,calls};
}
for(const [layout,viewport] of Object.entries({desktop:{width:1280,height:1000},mobile:{width:390,height:844}})) {
 test('username/password page retries and signs in through its same-origin rewrite: '+layout,{timeout:90000},async t=>{
  await mkdir('test-results',{recursive:true});
  const {appOrigin,otherOrigin,calls}=await usernameAuthServers(t);
  const {context,unexpected}=await authorizedBrowserContext(t,viewport,[appOrigin,otherOrigin]);
  await context.addInitScript(()=>{
   let listener;
   const auth={currentUser:null,
    onAuthStateChanged(fn){listener=fn;fn(null);},
    async signInWithCustomToken(token){
     if(token!=='synthetic-custom-token')throw Error('Unexpected synthetic token');
     auth.currentUser={uid:'synthetic-user',displayName:'Synthetic User'};listener(auth.currentUser);
    },
    async signOut(){auth.currentUser=null;listener(null);},
   };
   window.firebase={auth:()=>auth,app:()=>({options:{authDomain:'synthetic.firebaseapp.com'}})};
  });
  const page=await context.newPage(),errors=[],warnings=[],authRequests=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());if(message.type()==='warning')warnings.push(message.text());});
  page.on('request',request=>{if(new URL(request.url()).pathname==='/auth')authRequests.push({url:request.url(),method:request.method(),body:request.postDataJSON()});});
  await page.goto(appOrigin+'/');assert.equal(new URL(page.url()).origin,appOrigin);
  assert.equal(await page.title(),'Firebase Functions demo to Sign In with username/password');
  assert.ok((await page.locator('body').innerText()).includes('Sign in with username/password demo'));
  assert.equal(await page.locator('nextjs-portal,vite-error-overlay').count(),0);
  assert.equal(await page.locator('#demo-signed-out-card').isVisible(),true);
  await page.getByLabel('Username',{exact:true}).fill('synthetic-user');
  await page.getByLabel('Password',{exact:true}).fill('synthetic-wrong-password');
  await page.getByRole('button',{name:/Sign in$/,exact:false}).click();
  await page.waitForFunction(()=>document.querySelector('#demo-sign-in-error').textContent==='Invalid username or password');
  assert.equal(await page.locator('#demo-signed-in-card').isVisible(),false);assert.equal(calls.tokens.length,0);
  await page.getByLabel('Password',{exact:true}).fill('synthetic-right-password');
  await page.getByRole('button',{name:/Sign in$/,exact:false}).click();
  await page.waitForFunction(()=>document.querySelector('#demo-signed-in-card').style.display==='block');
  assert.equal(await page.locator('#demo-name-container').innerText(),'Synthetic User');
  assert.equal(await page.locator('#demo-uid-container').innerText(),'synthetic-user');
  assert.equal(await page.locator('#demo-sign-in-error').innerText(),'');
  assert.equal(authRequests.length,2);assert.ok(authRequests.every(r=>r.url===appOrigin+'/auth'&&r.method==='POST'));
  assert.deepEqual(authRequests.map(r=>r.body),[{username:'synthetic-user',password:'synthetic-wrong-password'},{username:'synthetic-user',password:'synthetic-right-password'}]);
  assert.deepEqual(calls.tokens,['synthetic-user']);
  const dimensions=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth}));
  assert.ok(dimensions.document<=dimensions.viewport+1,'The signed-in page must fit the viewport.');
  await page.screenshot({path:'test-results/username-same-origin-'+layout+'.png',fullPage:true});
  await page.getByRole('button',{name:'Sign out',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#demo-signed-out-card').style.display==='block');
  assert.equal(await page.locator('#demo-signed-in-card').isVisible(),false);
  assert.deepEqual(errors,[]);assert.deepEqual(warnings,[]);assert.deepEqual(unexpected,[]);
  for(const secret of ['synthetic-wrong-password','synthetic-right-password','synthetic-custom-token'])assert.ok(!JSON.stringify(calls.logs).includes(secret));
  t.diagnostic('Actual username page/handler and tracked Hosting route: invalid credentials, retry, successful token exchange and sign-out. No real service-account file, SDK authentication, HTTP-bin call, provider account or deployment was used. Remote theme/SDK scripts are omitted.');
 });
 test('another browser origin cannot read or preflight the username token exchange: '+layout,{timeout:90000},async t=>{
  const {appOrigin,otherOrigin,calls}=await usernameAuthServers(t);
  const {context,unexpected}=await authorizedBrowserContext(t,viewport,[appOrigin,otherOrigin]);
  const page=await context.newPage(),errors=[],messages=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(['error','warning'].includes(message.type()))messages.push(message.text());});
  await page.goto(otherOrigin);assert.equal(await page.title(),'Other origin');
  const result=await page.evaluate(async api=>{
   const control=await fetch(api+'/public-control',{credentials:'omit'});
   let blocked=false;
   try{await fetch(api+'/auth',{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'synthetic-user',password:'synthetic-right-password'})});}
   catch{blocked=true;}
   return {control:await control.text(),blocked};
  },appOrigin);
  assert.deepEqual(result,{control:'Synthetic public control',blocked:true});
  assert.equal(calls.requests.length,0);assert.equal(calls.tokens.length,0);
  const direct=await fetch(appOrigin+'/auth',{method:'POST',headers:{Origin:otherOrigin,'Content-Type':'application/json'},body:JSON.stringify({username:'synthetic-user',password:'synthetic-right-password'})});
  assert.equal(direct.status,200);assert.deepEqual(await direct.json(),{token:'synthetic-custom-token'});
  assert.equal(direct.headers.get('access-control-allow-origin'),null);
  assert.equal(direct.headers.get('access-control-allow-credentials'),null);
  assert.deepEqual(calls.tokens,['synthetic-user']);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  assert.ok(messages.length>=1&&messages.every(value=>value.includes(appOrigin)&&/Cross-Origin Request Blocked/.test(value)&&/Access-Control-Allow-Origin|CORS/i.test(value)));
  t.diagnostic('Firefox enforces the cross-origin JSON preflight boundary. The public control and direct credential-bearing non-browser exchange still work. CORS is a browser response policy, not authentication or rate limiting.');
 });
}


// Actual search source and tracked Hosting route with synthetic provider SDKs.
// The fixed source is compiled before any HTTP request is accepted.
async function searchSampleServers(t) {
 const uid='SyntheticUserA',calls={verified:[],keys:[],logs:[]};
 const app={middleware:[],routes:{},use(fn){this.middleware.push(fn);},get(paths,fn){for(const path of Array.isArray(paths)?paths:[paths])this.routes[path]=fn;}};
 const modules={
  'firebase-functions':{https:{onRequest:fn=>fn},config:()=>({algolia:{app_id:'synthetic-app',api_key:'synthetic-admin',search_key:'synthetic-search'}}),firestore:{document:()=>({onCreate:fn=>fn})}},
  'firebase-admin':{initializeApp(){},auth:()=>({verifyIdToken:async token=>{
   calls.verified.push(token);if(token!=='synthetic-id-token')throw Error('synthetic-private-provider-error');
   return {uid,email:'synthetic-private-email'};
  }})},
  express:()=>app,
  algoliasearch:()=>({generateSecuredApiKey:(key,params)=>{
   assert.equal(key,'synthetic-search');assert.equal(params.userToken,uid);
   assert.equal(params.filters,'author:'+JSON.stringify(uid));
   calls.keys.push(params);return 'synthetic-scoped-key';
  }}),
 };
 const exports={};
 vm.runInNewContext(await readFile('fulltext-search-firestore/functions/index.js','utf8'),{
  exports,console:{log:(...args)=>calls.logs.push(args),error:(...args)=>calls.logs.push(args)},
  require:name=>{assert.ok(Object.hasOwn(modules,name),'Unexpected fixture module '+name);return modules[name];},
 },{filename:'fulltext-search-firestore/functions/index.js',timeout:1000});
 assert.equal(exports.getSearchKey,app);assert.equal(app.routes['/'],app.routes['/search-key']);
 const config=JSON.parse(await readFile('fulltext-search-firestore/firebase.json','utf8'));
 const rewrite=config.hosting.rewrites.find(rule=>rule.source==='/search-key');
 assert.equal(rewrite?.function,'getSearchKey');
 const server=http.createServer(async(req,res)=>{
  try {
   const url=new URL(req.url,'http://fixture.invalid');
   if(['/', '/index.js'].includes(url.pathname)) {
    const name=url.pathname==='/'?'index.html':'index.js';
    let body=await readFile(resolve(root,'fulltext-search-firestore/public',name));
    if(name==='index.html')body=fixtureHtml(body.toString());
    res.setHeader('Content-Type',name==='index.html'?'text/html':'application/javascript');res.end(body);return;
   }
   if(url.pathname==='/public-control') {
    res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Content-Type','text/plain');res.end('Synthetic public control');return;
   }
   if(url.pathname==='/markup-control') {
    res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Markup control</title><img src=/missing-control onerror="window.searchInjected=true">');return;
   }
   const routePath=url.pathname===rewrite.source?rewrite.source:url.pathname==='/direct-api/'?'/':null;
   if(!routePath){res.statusCode=404;res.end('Not found');return;}
   res.status=code=>{res.statusCode=code;return res;};
   res.sendStatus=code=>{res.statusCode=code;res.end(String(code));return res;};
   res.send=value=>{res.end(String(value));return res;};
   res.set=(name,value)=>{res.setHeader(name,value);return res;};
   res.json=value=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value));return res;};
   let index=0;
   const next=()=>{
    const middleware=app.middleware[index++];if(middleware)return middleware(req,res,next);
    if(req.method==='GET'&&app.routes[routePath])return app.routes[routePath](req,res);
    return res.status(404).send('Not found');
   };
   await next();
  } catch {res.statusCode=500;res.end('Synthetic transport failure');}
 });
 const other=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Other origin</title><h1>Other origin</h1>');});
 for(const item of [server,other]) {
  await new Promise((resolve,reject)=>{item.once('error',reject);item.listen(0,'127.0.0.1',resolve);});
  t.after(async()=>{item.closeAllConnections();await new Promise(resolve=>item.close(resolve));});
 }
 return {appOrigin:'http://127.0.0.1:'+server.address().port,otherOrigin:'http://127.0.0.1:'+other.address().port,calls,uid};
}
for(const [layout,viewport] of Object.entries({desktop:{width:1280,height:1000},mobile:{width:390,height:844}})) {
 test('search page preserves authenticated/public demo flows, text results and recoverable note writes: '+layout,{timeout:90000},async t=>{
  await mkdir('test-results',{recursive:true});
  const {appOrigin,otherOrigin,calls,uid}=await searchSampleServers(t);
  const {context,unexpected}=await authorizedBrowserContext(t,viewport,[appOrigin,otherOrigin]);
  await context.addInitScript(()=>{
   window.syntheticToken='synthetic-id-token';window.syntheticSearchFailure=false;window.syntheticWrites=[];
   window.syntheticWriteMode='pending';window.syntheticSearches=[];
   const auth={currentUser:null,async signInAnonymously(){auth.currentUser={uid:'SyntheticUserA',getIdToken:async()=>window.syntheticToken};}};
   window.firebase={auth:()=>auth,firestore:()=>({collection:name=>({add:async value=>{
    if(name!=='notes')throw Error('Unexpected synthetic collection');
    window.syntheticWrites.push(value);
    if(window.syntheticWriteMode==='failure')throw Error('synthetic-private-write-error');
    if(window.syntheticWriteMode==='pending')await new Promise(resolve=>{window.finishSyntheticWrite=resolve;});
    return {id:'synthetic-note'};
   }})})};
   window.algoliasearch=(app,key)=>({initIndex:name=>({search:async params=>{
    if(app!=='synthetic-app'||name!=='notes'||!['synthetic-scoped-key','synthetic-public-key'].includes(key))throw Error('Unexpected synthetic search inputs');
    window.syntheticSearches.push({key,params});
    if(window.syntheticSearchFailure)throw Error('synthetic-private-search-error');
    return {hits:[{text:key==='synthetic-public-key'?'Synthetic public note':'<img src=x onerror=window.searchInjected=true>Synthetic private note'}]};
   }})});
  });
  const control=await context.newPage();await control.goto(appOrigin+'/markup-control');
  await control.waitForFunction(()=>window.searchInjected===true);await control.close();
  const page=await context.newPage(),errors=[],warnings=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());if(message.type()==='warning')warnings.push(message.text());});
  await page.goto(appOrigin);assert.equal(await page.title(),'Full Text Search via Algolia and Cloud Firestore');
  assert.ok((await page.locator('body').innerText()).includes('Results'));
  assert.equal(await page.locator('nextjs-portal,vite-error-overlay').count(),0);
  await page.getByRole('button',{name:'Search',exact:true}).click();
  assert.equal(await page.locator('#status').innerText(),'Set ALGOLIA_APP_ID in index.js before searching.');
  assert.equal(calls.keys.length,0);assert.equal(await page.getByRole('button',{name:'Search',exact:true}).isEnabled(),true);
  await page.evaluate(()=>{ALGOLIA_APP_ID='synthetic-app';});
  await page.getByLabel('Search notes',{exact:true}).fill('synthetic query');
  await page.getByRole('button',{name:'Search',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Search complete.');
  assert.equal(calls.keys.length,1);assert.equal(calls.keys[0].userToken,uid);
  assert.ok((await page.locator('#results').innerText()).includes('<img src=x onerror=window.searchInjected=true>Synthetic private note'));
  assert.equal(await page.locator('#results img').count(),0);assert.notEqual(await page.evaluate(()=>window.searchInjected),true);
  await page.evaluate(()=>{window.syntheticToken='synthetic-invalid-token';});
  await page.getByRole('button',{name:'Search',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Search failed. Please try again.');
  assert.equal(await page.locator('#results').innerText(),'');assert.equal(calls.keys.length,1);
  await page.evaluate(()=>{window.syntheticToken='synthetic-id-token';window.syntheticSearchFailure=true;});
  await page.getByRole('button',{name:'Search',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Search failed. Please try again.');
  assert.ok(!(await page.locator('body').innerText()).includes('synthetic-private-search-error'));
  await page.evaluate(()=>{window.syntheticSearchFailure=false;});
  await page.getByRole('button',{name:'Search',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Search complete.');
  const keyCount=calls.keys.length;
  await page.evaluate(()=>{ALGOLIA_SEARCH_KEY='synthetic-public-key';});
  await page.getByRole('button',{name:'Search',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Search complete.');
  assert.ok((await page.locator('#results').innerText()).includes('Synthetic public note'));assert.equal(calls.keys.length,keyCount);
  await page.evaluate(()=>{ALGOLIA_SEARCH_KEY='';});
  await page.getByLabel('Note text',{exact:true}).fill('Synthetic submitted note');
  await page.getByRole('button',{name:'Add Note to Firestore / Algolia',exact:true}).click();
  await page.waitForFunction(()=>window.syntheticWrites.length===1&&typeof window.finishSyntheticWrite==='function');
  assert.equal(await page.getByRole('button',{name:'Search',exact:true}).isDisabled(),true);
  assert.equal(await page.getByRole('button',{name:'Add Note to Firestore / Algolia',exact:true}).isDisabled(),true);
  await page.getByLabel('Note text',{exact:true}).fill('Synthetic next note');
  await page.evaluate(()=>window.finishSyntheticWrite());
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Note saved.');
  assert.equal(await page.getByLabel('Note text',{exact:true}).inputValue(),'Synthetic next note');
  assert.deepEqual(await page.evaluate(()=>window.syntheticWrites[0]),{author:[uid],text:'Synthetic submitted note'});
  await page.evaluate(()=>{window.syntheticWriteMode='failure';});
  await page.getByRole('button',{name:'Add Note to Firestore / Algolia',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Could not save the note. Please try again.');
  assert.equal(await page.getByLabel('Note text',{exact:true}).inputValue(),'Synthetic next note');
  await page.evaluate(()=>{window.syntheticWriteMode='success';});
  await page.getByRole('button',{name:'Add Note to Firestore / Algolia',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Note saved.');
  assert.equal(await page.getByLabel('Note text',{exact:true}).inputValue(),'');
  await page.getByRole('button',{name:'Search',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Search complete.');
  const dimensions=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth}));
  assert.ok(dimensions.document<=dimensions.viewport+1,'The search page must fit the viewport.');
  assert.deepEqual(errors,[]);assert.deepEqual(warnings,[]);assert.deepEqual(unexpected,[]);
  for(const value of ['synthetic-id-token','synthetic-private-provider-error','synthetic-private-email'])assert.ok(!JSON.stringify(calls.logs).includes(value));
  await page.screenshot({path:'test-results/search-text-and-recovery-'+layout+'.png',fullPage:true});
  t.diagnostic('Actual page/client/handler with synthetic SDKs and tracked Hosting routing. A positive HTML control executes; the same markup remains text in results. Private/public modes, failed authorization, supplier errors, write retry and concurrent draft preservation are exercised. Real Algolia filtering, Firebase rules and provider deployment remain unverified.');
 });
 test('search key stays private to the browser origin while direct clients remain supported: '+layout,{timeout:90000},async t=>{
  const {appOrigin,otherOrigin,calls}=await searchSampleServers(t);
  const {context,unexpected}=await authorizedBrowserContext(t,viewport,[appOrigin,otherOrigin]);
  const page=await context.newPage(),errors=[],messages=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(['error','warning'].includes(message.type()))messages.push(message.text());});
  await page.goto(otherOrigin);assert.equal(await page.title(),'Other origin');
  const result=await page.evaluate(async api=>{
   const publicResponse=await fetch(api+'/public-control',{credentials:'omit'});
   let blocked=false;try{await fetch(api+'/search-key',{headers:{Authorization:'Bearer synthetic-id-token'}});}catch{blocked=true;}
   return {control:await publicResponse.text(),blocked};
  },appOrigin);
  assert.deepEqual(result,{control:'Synthetic public control',blocked:true});assert.equal(calls.keys.length,0);
  for(const path of ['/search-key','/direct-api/']) {
   const response=await fetch(appOrigin+path,{headers:{Origin:otherOrigin,Authorization:'Bearer synthetic-id-token'}});
   assert.equal(response.status,200);assert.deepEqual(await response.json(),{key:'synthetic-scoped-key'});
   assert.equal(response.headers.get('access-control-allow-origin'),null);assert.equal(response.headers.get('cache-control'),'private, no-store');
  }
  assert.equal(calls.keys.length,2);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  assert.ok(messages.length>=1&&messages.every(value=>value.includes(appOrigin)&&/Cross-Origin Request Blocked/.test(value)&&/Access-Control-Allow-Origin|CORS/i.test(value)));
 });
}
