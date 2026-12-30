import test from "node:test";
import assert from "node:assert/strict";
import {documentLinks,matchesDocument} from "../lib/document-filters.ts";

test("Categoria, tipo e vínculo de documentos são independentes",()=>{
  const base=["1","Termo","Contrato","01/01/2027","PDF","Ativo",""];
  const client=[...base,"Ana",""];
  const both=[...base,"Ana","Avaliação"];
  assert.deepEqual(documentLinks(base),["Sem vínculo"]);
  assert.equal(matchesDocument(client,"Contrato","PDF","Cliente"),true);
  assert.equal(matchesDocument(client,"Contrato","PDF","Venda / serviço"),false);
  assert.equal(matchesDocument(both,"Contrato","PDF","Venda / serviço"),true);
  assert.equal(matchesDocument(both,"Contrato","PDF","Cliente"),true);
  assert.equal(matchesDocument(client,"Cliente","PDF","Cliente"),false);
  assert.equal(matchesDocument(client,"Contrato","Texto","Cliente"),false);
  assert.equal(matchesDocument(base,"Todos","Todos","Todos"),true);
});
import {documentMetric} from "../lib/document-filters.ts";
test("Indicadores de documentos distinguem vínculo e data original do upload",()=>{
 const rows=[["1","A","Teste","07/01/2027","PDF","Ativo","","Ana"],["2","B","Outra","07/01/2027","PDF","Ativo","","","","","31/12/2026"]];
 assert.equal(documentMetric("Uploads recentes",rows,new Date(2027,0,7)),1);
 assert.equal(documentMetric("Vinculados a clientes",rows),1);
 assert.equal(documentMetric("Arquivos da empresa",rows),1);
});
