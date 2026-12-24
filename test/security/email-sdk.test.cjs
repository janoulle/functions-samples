const test = require('node:test');
const assert = require('node:assert/strict');
const {createRequire} = require('node:module');
const path = require('node:path');

test('The current email SDK keeps the text-payload contract with mocked transport',async t=>{
 const calls=[];
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  assert.equal(new URL(typeof url==='string'?url:url.url).origin,'https://api.resend.com');
  calls.push(options);
  return new Response(JSON.stringify({id:'synthetic-message-id'}),{status:200,headers:{'content-type':'application/json'}});
 });
 const requireSample=createRequire(path.resolve('email-confirmation/functions/package.json'));
 const {Resend}=requireSample('resend');
 const client=new Resend('synthetic-not-a-real-key');
 const result=await client.emails.send({from:'sender@example.invalid',to:'recipient@example.invalid',subject:'Synthetic fixture',text:'Synthetic fixture'});
 assert.equal(result.data.id,'synthetic-message-id');
 assert.equal(result.error,null);
 assert.equal(calls.length,1);
 const payload=JSON.parse(calls[0].body);
 assert.equal(payload.subject,'Synthetic fixture');
 assert.equal(payload.text,'Synthetic fixture');
 assert.ok(JSON.stringify(payload.to).includes('recipient@example.invalid'));
});
