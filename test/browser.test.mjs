import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(resolve('tooling/browser/package.json'));
const {firefox}=require('playwright');
const root=resolve('.'),origin='https://synthetic.invalid';
const payload='<img src=x onerror="window.syntheticInjection=true">Synthetic café';
const safeHtml=source=>source.replace(/<script\b[^>]*src=["'](?:https?:|\/\/|\/__\/firebase\/)[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*href=["']https?:[^>]*>/gi,'');
for(const [layout,viewport] of Object.entries({desktop:{width:1280,height:1000},mobile:{width:390,height:844}})) {
 for(const sample of ['authenticated-json-api','image-maker','okta-auth','exif-images']) {
  test(sample+' synthetic browser contract: '+layout,{timeout:90000},async t=>{
   await mkdir('test-results',{recursive:true});
   const browser=await firefox.launch({headless:true});t.after(()=>browser.close());
   const context=await browser.newContext({viewport,serviceWorkers:'block'});
   const errors=[],warnings=[],blocked=[],requests=[];
   await context.addInitScript(()=>{
    const auth={currentUser:null,onAuthStateChanged(fn){window.authState=fn;fn(null);},signOut(){auth.currentUser=null;window.authState(null);},signInWithPopup(){auth.currentUser={getIdToken:async()=> 'synthetic-not-a-real-token'};window.authState(auth.currentUser);},signInAnonymously(){auth.currentUser={uid:'synthetic-anonymous-user'};window.authState(auth.currentUser);return Promise.resolve();}};
    const getAuth=()=>auth;getAuth.GoogleAuthProvider=function(){};
    window.firebase={auth:getAuth,
     storage:()=>({ref:path=>({put:()=>new Promise(resolve=>{
      window.exifPath=path;
      window.exifUploadDone=()=>resolve({ref:{getDownloadURL:async()=>window.exifNextUrl||'https://synthetic.invalid/fixture-upload.png'}});
     })})}),
     database:()=>({ref:path=>({off(){window.exifListenerStopped=true;},on(event,handler){window.exifMetadataHandler=handler;window.exifMetadataPath=path;}})})
    };
   });
   await context.routeWebSocket('**/*',socket=>socket.close());
   await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin){blocked.push(url.origin);return route.abort('blockedbyclient');}
    if(url.pathname==='/fixture-okta-widget.js') return route.fulfill({contentType:'application/javascript',body:await readFile(resolve(process.env.PUBLIC_BROWSER_ASSETS,'okta-sign-in.min.js'))});
    if(url.pathname==='/okta-config.js') return route.fulfill({contentType:'application/javascript',body:"const OKTA_ORG_URL='https://synthetic-idp.invalid';const OKTA_CLIENT_ID='synthetic-client';const CUSTOM_TOKEN_ENDPOINT='https://synthetic.invalid/api/firebaseCustomToken';"});
    if(url.pathname.startsWith('/api/')) {
     requests.push({url:url.pathname,method:route.request().method(),headers:route.request().headers(),body:route.request().postData()});
     if(sample==='authenticated-json-api') return route.fulfill({contentType:'application/json',body:JSON.stringify(url.pathname==='/api/messages'&&route.request().method()==='POST'?{category:payload,message:payload}:url.pathname==='/api/messages'?[{key:'synthetic-message',message:payload}]:{message:payload})});
     return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="blue"/></svg>'});
    }
    let relative=url.pathname.slice(1)||'index.html';
    const file=resolve(root,sample,'public',relative);
    assert.ok(file.startsWith(resolve(root,sample,'public')+'/'));
    let body=await readFile(file);
    if(relative==='index.html') {
     if(sample==='okta-auth') {
      body=body.toString().replace(/src="https:\/\/global.oktacdn.com\/[^"]+"/,'src="/fixture-okta-widget.js"');
      body=safeHtml(body).replace('<script src="/okta-config.js">','<script>window.widgetCalls=0;const OriginalWidget=window.OktaSignIn;window.OktaSignIn=function(config){window.widgetConfig=config;const widget=new OriginalWidget(config);window.widgetApi={showSignIn:typeof widget.showSignIn,callback:typeof widget.authClient.isLoginRedirect};widget.showSignIn=()=>{window.widgetCalls++;return new Promise(()=>{});};return widget;};</script><script src="/okta-config.js">');
     } else body=safeHtml(body.toString());
    }
    return route.fulfill({contentType:{'.html':'text/html','.js':'application/javascript','.css':'text/css'}[extname(relative)]||'application/octet-stream',body});
   });
   const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
   page.on('console',message=>{if(message.type()==='error')errors.push(message.text());if(message.type()==='warning')warnings.push(message.text());});
   await page.goto(origin+'/index.html');
   assert.equal(new URL(page.url()).origin,origin);
   assert.ok((await page.locator('body').innerText()).trim().length>10);
   assert.equal(await page.locator('nextjs-portal, vite-error-overlay').count(),0);
   if(sample==='authenticated-json-api') {
    assert.match(await page.title(),/Authenticated JSON API/i);
    await page.waitForFunction(()=>!!window.demo?.$messageTextarea);
    assert.equal(await page.locator('#demo-message').isDisabled(),true);
    await page.locator('#demo-sign-in-button').click();
    await page.locator('#demo-message').fill(payload);
    await page.locator('#demo-create-message').click();
    await page.waitForFunction(()=>document.querySelector('#demo-create-message-result').textContent.includes('Synthetic café'));
    assert.equal(await page.locator('#demo-create-message-result img').count(),0);
    assert.ok((await page.locator('#demo-create-message-result b').innerText()).includes(payload));
    assert.equal(await page.locator('#demo-message').inputValue(),'');
    const post=requests.find(r=>r.method==='POST');assert.equal(post.headers.authorization,'Bearer synthetic-not-a-real-token');assert.equal(JSON.parse(post.body).message,payload);
    await page.locator('#message-list-button-all').click();
    await page.waitForFunction(()=>document.querySelector('#demo-message-details').textContent.includes('Synthetic café'));
    assert.equal(await page.locator('#demo-message-list img').count(),0);
    await page.locator('#demo-sign-out-button').click();
    assert.equal(await page.locator('#demo-message').isDisabled(),true);
    assert.equal(await page.locator('#demo-message-details').innerText(),'');
   } else if(sample==='image-maker') {
    assert.match(await page.title(),/Image Maker/i);
    const before=await page.locator('.raySection').count();
    await page.getByText('Add New Tracer',{exact:true}).click();assert.equal(await page.locator('.raySection').count(),before+1);
    await page.getByText('Remove Last Tracer',{exact:true}).click();assert.equal(await page.locator('.raySection').count(),before);
    while (await page.locator('.raySection').count()<8) await page.getByRole('button',{name:'Add New Tracer',exact:true}).click();
    assert.equal(await page.getByRole('button',{name:'Add New Tracer',exact:true}).isDisabled(),true);
    await page.evaluate(()=>addTracer());assert.equal(await page.locator('.raySection').count(),8);
    await page.getByText('Remove Last Tracer',{exact:true}).click();
    assert.equal(await page.getByRole('button',{name:'Add New Tracer',exact:true}).isDisabled(),false);
    while (await page.locator('.raySection').count()>before) await page.getByText('Remove Last Tracer',{exact:true}).click();
    const requestsBefore=requests.length;
    await page.locator('#sampleSeries').fill('not JSON');await page.evaluate(()=>generateSparkChart());
    assert.ok((await page.locator('#spark-png').innerText()).includes('4,096'));
    assert.equal(requests.length,requestsBefore);
    await page.locator('#sampleSeries').fill('[0,2,4]');await page.evaluate(()=>generateSparkChart());
    await page.waitForFunction(()=>document.querySelector('#spark-png img')?.naturalWidth===80);
    await page.evaluate(()=>generateClock());
    await page.waitForFunction(()=>document.querySelector('#clock-png img')?.naturalWidth===80);
    assert.equal(await page.locator('#clock-directions').isVisible(),false);
    assert.equal(await page.locator('#clock-png .loading').count(),0);
    const rejected=await page.evaluate(()=>{try{updateImage('clock','https://external.invalid/unsafe');return false;}catch{return true;}});assert.equal(rejected,true);
    await page.evaluate(value=>updateImage('ray','/api/ray?tracers='+encodeURIComponent(value)),payload);
    await page.waitForFunction(()=>document.querySelector('#ray-png img')?.naturalWidth===80);
    assert.equal(await page.locator('#ray-png img').count(),1);
   } else if(sample==='exif-images') {
    assert.equal(await page.title(),'Image Metadata Extractor');
    const headingBounds=await page.locator('h3').evaluate(el=>({right:el.getBoundingClientRect().right,width:window.innerWidth}));
    assert.ok(headingBounds.right<=headingBounds.width,'EXIF heading must fit its viewport');
    await page.waitForFunction(()=>!!window.demo && !document.querySelector('#demo-file').disabled);
    const filename='<img src=x onerror=syntheticInjection=true>.png';
    await page.locator('#demo-file').setInputFiles({name:filename,mimeType:'image/png',buffer:Buffer.from('synthetic upload bytes')});
    assert.equal(await page.locator('#demo-file').isDisabled(),true);
    await page.evaluate(()=>window.exifUploadDone());
    await page.waitForFunction(()=>document.querySelector('#demo-link a') && !document.querySelector('#demo-file').disabled);
    assert.ok((await page.locator('#demo-link a').innerText()).endsWith('/'+filename));
    assert.equal(await page.locator('#demo-link a').getAttribute('href'),origin+'/fixture-upload.png');
    assert.equal(await page.locator('#demo-link img').count(),0);
    await page.evaluate(value=>window.exifMetadataHandler({val:()=>({description:value})}),payload);
    assert.ok((await page.locator('#demo-metadata').innerText()).includes('Synthetic café'));
    assert.equal(await page.locator('#demo-metadata img').count(),0);
    assert.equal(await page.evaluate(()=>window.exifMetadataPath),await page.evaluate(()=>window.exifPath.replace(/\./g,'*')));
    await page.screenshot({path:'test-results/exif-safe-content-'+layout+'.png',fullPage:true});
    await page.evaluate(()=>{window.exifNextUrl='javascript:window.syntheticInjection=true';});
    await page.locator('#demo-file').setInputFiles({name:'unsafe-url.png',mimeType:'image/png',buffer:Buffer.from('synthetic upload bytes')});
    assert.equal(await page.locator('#demo-file').isDisabled(),true);
    assert.equal(await page.evaluate(()=>window.exifListenerStopped),true);
    await page.evaluate(()=>window.exifUploadDone());
    await page.waitForFunction(()=>document.querySelector('#demo-link').textContent==='Upload failed. Please try again.' && !document.querySelector('#demo-file').disabled);
    assert.equal(await page.locator('#demo-link a').count(),0);
    assert.deepEqual(errors,['Upload failed.']);errors.length=0;
    await page.evaluate(()=>{window.exifNextUrl='https://synthetic.invalid/fixture-upload.png';});
    await page.locator('#demo-file').setInputFiles({name:'recovered.png',mimeType:'image/png',buffer:Buffer.from('synthetic upload bytes')});
    await page.evaluate(()=>window.exifUploadDone());
    await page.waitForFunction(()=>document.querySelector('#demo-link a') && !document.querySelector('#demo-file').disabled);
    assert.ok((await page.locator('#demo-link a').innerText()).endsWith('/recovered.png'));
   } else {
    assert.equal(await page.title(),'Okta sign-in demo');
    await page.waitForFunction(()=>window.widgetCalls===1);
    assert.deepEqual(await page.evaluate(()=>window.widgetApi),{showSignIn:'function',callback:'function'});
    assert.equal(await page.evaluate(()=>window.widgetConfig.authParams.pkce),true);
    assert.equal(await page.evaluate(()=>window.widgetConfig.redirectUri),origin+'/index.html');
    await page.evaluate(value=>window.authState({displayName:value,email:'fixture@example.invalid',uid:'synthetic-id'}),payload);
    assert.equal(await page.locator('#user-info img').count(),0);
    assert.equal(await page.locator('#user-info td').first().innerText(),payload);
    assert.equal(await page.locator('#user-info th').count(),3);
    await page.evaluate(()=>renderUserProfile(document.getElementById('user-info'),{displayName:'Synthetic café',email:'fixture@example.invalid',uid:'synthetic-id'}));
   }
   assert.equal(await page.evaluate(()=>!!window.syntheticInjection),false);
   assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);assert.deepEqual(warnings,[]);
   if(sample==='image-maker'||sample==='exif-images') {
    const width=await page.locator('.mdl-layout__content').evaluate(el=>({scroll:el.scrollWidth,client:el.clientWidth}));
    assert.ok(width.scroll<=width.client+1,'Sample controls overflow their viewport');
    await page.locator('.mdl-layout__content').evaluate(el=>{el.scrollTop=0;});
   }
   await page.screenshot({path:'test-results/'+sample+'-'+layout+'.png',fullPage:true});
   t.diagnostic('Production consumers only; Firebase/auth/image transports are synthetic. External provider scripts and styles are excluded. No live authentication or cloud request is exercised.');
  });
 }
}
