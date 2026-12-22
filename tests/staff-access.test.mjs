import test from "node:test";
import assert from "node:assert/strict";
import {appModules,defaultPermissions,canAccess,canWrite,validatePermissions,canManageAccess} from "../lib/access-control.ts";
for(const role of ["owner","admin","reception","employee"]){
  test(role+" - áreas comuns exigem vínculo ativo",()=>{
    const m={role,active:true,permissions:{}};
    for(const view of ["Início","Configurações","Assistente","Primeiros passos"]){
      assert.ok(canAccess(m,view));
      assert.equal(canAccess({...m,active:false},view),false);
    }
    assert.equal(canManageAccess(m),["owner","admin"].includes(role));
    if(canManageAccess(m))for(const [,view] of appModules)assert.ok(canAccess(m,view));
  });
}
test("Recepção acessa conversas e consulta catálogo sem acesso clínico ou financeiro",()=>{
 const m={role:"reception",active:true,permissions:defaultPermissions("reception")};
 for(const v of ["Agenda","Tarefas","Clientes","Atendimento","CRM","Catálogo","Ponto"])assert.ok(canAccess(m,v));
 for(const v of ["Financeiro","Prontuário","Relatórios"])assert.equal(canAccess(m,v),false);
 for(const action of ["create","edit","delete"])assert.equal(canWrite(m,"catalog",action),false);
 m.permissions=validatePermissions({...m.permissions,"catalog:edit":true,"agenda:delete":false,"agenda:invalid":true});
 assert.ok(canWrite(m,"catalog","edit"));assert.equal(canWrite(m,"agenda","delete"),false);
 assert.ok(canWrite(m,"agenda","create"));assert.equal(m.permissions["agenda:invalid"],undefined);
 m.permissions.catalog=false;assert.equal(canWrite(m,"catalog","edit"),false);
});
