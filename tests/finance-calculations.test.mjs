import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const exports={};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../app/inicio/finance-model.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,Date});

test('installments preserve cents and clamp end-of-month dates',()=>{
 const parts=exports.splitInstallments('fixture',10001,3,'2026-01-31');
 assert.equal(parts.reduce((sum,part)=>sum+part.amountCents,0),10001);
 assert.deepEqual(Array.from(parts,part=>part.dueDate),['2026-01-31','2026-02-28','2026-03-31']);
});

test('cash reports use settled amounts and exclude cancelled transactions',()=>{
 const entry={id:'fixture',kind:'income',source:'manual',competenceDate:'2026-10-14',grossCents:10000,discountBps:0,taxBps:0,feeBps:0,directCostCents:0,installments:exports.splitInstallments('fixture',10000,2,'2026-10-14')};
 entry.installments[0]={...entry.installments[0],status:'paid',settledAt:'2026-10-14'};
 const range={start:'2026-10-01',end:'2026-10-31'};
 assert.equal(exports.summarize([entry],range,'cash').receivedCents,5000);
 assert.equal(exports.summarize([entry],range,'cash').profitCents,5000);
 assert.equal(exports.summarize([entry],range,'accrual').grossCents,10000);
 assert.equal(exports.summarize([{...entry,cancelled:true}],range,'cash').receivableCents,0);
});

test("textos padrão do Financeiro não têm acentos quebrados", () => {
  assert.doesNotMatch(JSON.stringify([exports.defaultSettings,exports.periods]), /[ÂÃ][\u0080-\u00bf]/);
});
