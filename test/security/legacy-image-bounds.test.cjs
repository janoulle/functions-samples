const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');

function load() {
 const calls={canvases:[],ray:[],spark:[],pipes:0};const routes=new Map();
 const app={get:(route,handler)=>routes.set(route,handler)};
 class Canvas {
  constructor(width,height){this.width=width;this.height=height;calls.canvases.push({width,height});}
  getContext(){return {};}
  pngStream(){return {pipe:()=>calls.pipes++};}
 }
 const modules={
  'firebase-functions':{https:{onRequest:handler=>handler}},
  express:()=>app,'canvas-prebuilt':Canvas,
  './clock':()=>{},'./ray':(...args)=>calls.ray.push(args),'./sparkline':(...args)=>calls.spark.push(args),
 };
 vm.runInNewContext(readFileSync('image-maker/functions/index.js','utf8'),{
  exports:{},require:name=>{assert.ok(Object.hasOwn(modules,name),'Unexpected module '+name);return modules[name];},
 },{filename:'image-maker/functions/index.js',timeout:1000});
 return {calls,routes};
}
function response() {
 return {statusCode:null,ends:0,headers:{},
  status(code){this.statusCode=code;return this;},
  end(){this.ends++;return this;},
  set(name,value){this.headers[name]=value;return this;},
  writeHead(code,headers){this.statusCode=code;Object.assign(this.headers,headers);return this;},
 };
}
test('Ray requests preserve normal UI depths and allocate only a bounded canvas',()=>{
 const {calls,routes}=load();const res=response();
 routes.get('/api/ray')({query:{tracers:JSON.stringify([27,1,13])}},res);
 assert.equal(res.statusCode,200);assert.equal(calls.pipes,1);assert.equal(calls.ray.length,3);
 assert.deepEqual(calls.canvases,[{width:729,height:243}]);
 assert.ok(calls.ray.every(args=>Number.isInteger(args[0]) && args[0]>=1 && args[0]<=27));
});
test('Invalid or oversized ray requests stop before native allocation or drawing',()=>{
 for(const value of [undefined,{},'not JSON','[]','[0]','[-1]','[28]','[1.5]','[1e309]','[[1]]',JSON.stringify(Array(9).fill(1)),' '.repeat(65537)]) {
  const {calls,routes}=load();const res=response();routes.get('/api/ray')({query:{tracers:value}},res);
  assert.equal(res.statusCode,422);assert.equal(res.ends,1);assert.equal(calls.canvases.length,0);assert.equal(calls.ray.length,0);
 }
});
test('Spark requests keep ordinary series and reject unbounded work before allocation',()=>{
 const {calls,routes}=load();const res=response();
 routes.get('/api/spark')({query:{series:'[0,2.5,100]'}},res);
 assert.equal(res.statusCode,200);assert.equal(calls.pipes,1);assert.deepEqual(calls.canvases,[{width:320,height:100}]);
 assert.deepEqual(Array.from(calls.spark[0][1]),[0,2.5,100]);
 for(const value of ['[]','no','[1e309]','[1e13]',JSON.stringify(Array(4097).fill(1)),' '.repeat(65537)]) {
  const other=load();const denied=response();other.routes.get('/api/spark')({query:{series:value}},denied);
  assert.equal(denied.statusCode,422);assert.equal(other.calls.canvases.length,0);assert.equal(other.calls.spark.length,0);
 }
});
test('Real sparkline arithmetic keeps zero and signed series finite and bounded',()=>{
 const module={exports:{}};
 vm.runInNewContext(readFileSync('image-maker/functions/sparkline.js','utf8'),{module},{filename:'image-maker/functions/sparkline.js',timeout:1000});
 for(const data of [[0,0],[-1e12,-0.001],[1,2]]) {
  const coordinates=[];const ctx={canvas:{width:320,height:100},lineTo:(...args)=>coordinates.push(args),fillRect:(...args)=>coordinates.push(args),stroke(){}};
  module.exports(ctx,data,{});
  assert.ok(coordinates.flat().every(Number.isFinite));
  assert.ok(coordinates.every(args=>Math.abs(args[1])<=200),'Coordinates stay within a bounded multiple of the canvas');
 }
});
