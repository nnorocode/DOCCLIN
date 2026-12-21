import test from 'node:test';
import assert from 'node:assert/strict';
import {clockPosition} from '../lib/clock-position.ts';
function start(radius=150,distance,business) {
  const ac = new AbortController();
  const geo = {
    watchPosition(ok,err){this.ok=accuracy=>ok({coords:{accuracy}});this.err=err;return 7;},
    clearWatch(id){this.cleared=id;}
  };
  const result=clockPosition(geo,radius,()=>{},ac.signal,distance,business);
  return {geo,result,ac};
}
test('aguarda precisão melhor e encerra a coleta',async()=>{
  const {geo,result}=start();
  geo.ok(870);geo.ok(101);geo.ok(100);
  assert.equal((await result).coords.accuracy,100);
  assert.equal(geo.cleared,7);
});
test('respeita raio menor sem expor a margem',async()=>{
  const {geo,result}=start(50);
  geo.ok(73);geo.ok(99);geo.err({code:3});
  await assert.rejects(result,/Não foi possível confirmar a localização\. Tente novamente com a localização precisa ativada\.$/);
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
  await assert.rejects(result,/Não foi possível confirmar/);
});

const clinic='8ef4b6a8-a7ed-41fa-8ffc-e8ebb86b024f';
test('refaz uma leitura imprecisa sem reutilizar posição em cache',async()=>{
  const {geo,result}=start(200,()=>50,clinic);
  geo.getCurrentPosition=(ok,err,options)=>{
    assert.equal(options.maximumAge,0);
    ok({coords:{accuracy:120}});
  };
  geo.ok(170);
  assert.equal((await result).coords.accuracy,120);
  assert.equal(geo.cleared,7);
});
test('apenas na clínica de teste aceita a incerteza inteira dentro do raio',async()=>{
  const {geo,result}=start(200,()=>95,clinic);
  geo.ok(105);
  assert.equal((await result).coords.accuracy,105);
});
test('aguarda se a margem ultrapassar a borda mesmo por uma fração de metro',async()=>{
  const {geo,result}=start(200,()=>95.01,clinic);
  geo.ok(105);geo.err({code:3});
  await assert.rejects(result,/Não foi possível confirmar/);
});
