import test from 'node:test';
import assert from 'node:assert/strict';
import {fullDatabaseFixture} from './full-database-fixture.mjs';
import {canonicalStorageKey as key} from '../lib/storage-key-aliases.ts';
import {supplierHistory} from '../lib/supplier-quotes.ts';
import {matchesDocument} from '../lib/document-filters.ts';

test('Compras → Fornecedores e filtros de Documentos com releitura e isolamento',async()=>{
  const f=await fullDatabaseFixture();
  try{
    const suppliers=key('gest-module-Fornecedores'), quotes=key('gest-purchase-quotes'), docs='gest-document-records';
    const company=['s1','Empresa fictícia'];
    const quote={id:'q1',supplierId:'s1',supplier:company[1],name:'Luva',date:'2026-12-01',price:42};
    await f.write(suppliers,[company]);
    await f.write(quotes,[quote]);
    await f.write(docs,[['d','Termo','Contrato','01/01/2027','PDF','Ativo','','Pessoa fictícia','']]);
    await f.asUser(f.users.admin);
    await f.write(suppliers,[['s1','Nome novo'],['s2','Nome novo']]);
    for(const id of [f.users.owner,f.users.admin]){
      await f.asUser(id);
      const rows=await f.visible(suppliers), saved=await f.visible(quotes);
      assert.deepEqual(supplierHistory(saved,rows,rows[0]),[quote]);
      assert.deepEqual(supplierHistory(saved,rows,rows[1]),[]);
      const [doc]=await f.visible(docs);
      assert.ok(matchesDocument(doc,'Contrato','PDF','Cliente'));
      assert.ok(!matchesDocument(doc,'Contrato','PDF','Venda / serviço'));
    }
    for(const id of [f.users.dentist,f.users.reception,f.other.owner]){
      await f.asUser(id);
      for(const k of [suppliers,quotes,docs]){
        assert.equal(await f.visible(k),null,k);
        await assert.rejects(f.write(k,[]),/Permission denied|não permite/);
      }
    }
  }finally{await f.db.close()}
});

test('Precificação → Catálogo mantém preço e comissão juntos em edição concorrente',async()=>{
  const f=await fullDatabaseFixture();
  try{
    const item=['svc','Serviço fictício','Serviço','2026-12-12','R$ 110,00','Ativo'];
    const entries={
      'gest-priced-catalog':{version:0,value:[item]},
      'state:Catálogo:commercial-terms':{version:0,value:{svc:{commissionRate:12}}},
      'state:Catálogo:inputs:svc':{version:0,value:{Tipo:'Serviço'}},
      'state:Precificação:draft':{version:0,value:{name:item[1]}},
    };
    const save=()=>f.one('select public.save_catalog_pricing($1,$2)',[f.business,entries]);
    await save();
    await f.asUser(f.users.admin);
    for(const entry of Object.values(entries)) entry.version=1;
    await f.write('state:Precificação:draft',{name:'Outra edição'});
    entries['gest-priced-catalog'].value=[item.with(4,'R$ 200,00')];
    entries['state:Catálogo:commercial-terms'].value.svc.commissionRate=20;
    await assert.rejects(save(),/alterado por outra pessoa/);
    assert.equal((await f.visible('state:Catálogo:commercial-terms')).svc.commissionRate,12);
    for(const id of Object.values(f.users)){
      await f.asUser(id);
      assert.deepEqual(await f.visible('gest-priced-catalog'),[item]);
    }
    await f.asUser(f.other.owner);
    assert.equal(await f.visible('gest-priced-catalog'),null);
  }finally{await f.db.close()}
});
