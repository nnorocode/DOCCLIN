import test from "node:test";
import assert from "node:assert/strict";
import { supplierHistory } from "../lib/supplier-quotes.ts";

const a=["a","Empresa QA"], b=["b","Empresa QA"];
const old={supplier:" empresa  QA ",date:"2026-01-01"};
const linked={supplier:"Nome antigo",supplierId:"a",date:"2026-02-01"};

test("Cotações antigas só entram pelo nome inequívoco e as novas acompanham o cadastro",()=>{
  assert.deepEqual(supplierHistory([old,linked],[a],a),[linked,old]);
  assert.deepEqual(supplierHistory([old,linked],[a,b],a),[linked]);
  assert.deepEqual(supplierHistory([old,linked],[a,b],b),[]);
  assert.deepEqual(supplierHistory([{...old,supplierId:"b"}],[a],a),[]);
});
