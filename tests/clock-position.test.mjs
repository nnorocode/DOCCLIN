import test from 'node:test';
import assert from 'node:assert/strict';
import {clockPosition} from '../lib/clock-position.ts';
function start(radius=150,distance) {
  const ac = new AbortController();
  const geo = {
    watchPosition(ok,err){this.ok=accuracy=>ok({coords:{accuracy}});this.err=err;return 7;},
    clearWatch(id){this.cleared=id;}
  };
  const result=clockPosition(geo,radius,()=>{},ac.signal,distance);
  return {geo,result,ac};
}
test('aguarda precisão melhor e encerra a coleta',async()=>{
  const {geo,result}=start();
  geo.ok(870);geo.ok(101);geo.ok(100);
  assert.equal((await result).coords.accuracy,100);
  assert.equal(geo.cleared,7);
});
test('respeita raio menor e informa melhor precisão',async()=>{
  const {geo,result}=start(50);
  geo.ok(73);geo.ok(99);geo.err({code:3});
  await assert.rejects(result,/73 m.*50 m/);
  assert.equal(geo.cleared,7);
});
test('interrompe se não autorizado',async()=>{
  const {geo,result}=start();geo.err({code:1});
  await assert.rejects(result,/Permita/);
  assert.equal(geo.cleared,7);
});
test('cancela ao sair da tela',async()=>{
  const {geo,result,ac}=start();ac.abort();
  await assert.rejects(result,/cancelada/);
  assert.equal(geo.cleared,7);
});
test('distingue proximidade da clínica da incerteza da leitura',async()=>{
  const {geo,result}=start(200,()=>2);
  geo.ok(105);geo.err({code:3});
  await assert.rejects(result,/Distância estimada.*2 m.*200 m.*Margem de erro.*105 m.*100 m/);
});
