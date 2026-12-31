import test from 'node:test'
import assert from 'node:assert/strict'
import {acceptable,advise,doubts,resolveTraining,suggestTraining} from '../supabase/functions/doc-reception/training.ts'
import {tones,toneReply,example} from '../supabase/functions/doc-reception/engine.ts'

test('cada tom tem uma prévia distinta',()=>{
 assert.equal(new Set(tones.map(t=>toneReply(example,t))).size,4)
 assert.equal(toneReply(example,'Natural'),example)
})
test('chat esclarece conflitos sem inventar valor ou responsável',()=>{
 const catalog=['120,00','150,00'].map(p=>['1','Limpeza','Serviço','',p,'Ativo'])
 const agenda=['Ana','Bia'].map(responsible=>({eventType:'consulta',service:'Limpeza',date:'2027-02-01',responsible}))
 const today='2027-01-01'
 const cfg=suggestTraining({},catalog,agenda,today)
 const issues=doubts(cfg,catalog,agenda,[],today)
 assert.deepEqual(issues.map(i=>i.ask),['prices','professional'])
 assert.match(advise('R$ 130',cfg,issues[0]).value,/Limpeza custa R\$ 130/)
 assert.equal(advise('Pular',cfg,issues[1]).field,undefined)
})
test('orientação comercial coexiste com endereço atualizado',()=>{
 const faq=advise('Aceitamos Pix e cartão',{}).value
 assert.match(faq,/pix;cartao/)
 const result=resolveTraining({faq},suggestTraining({address:'Rua Azul'},[],[],'2027-01-01'))
 assert.match(result.faq,/Rua Azul/)
 assert.match(result.faq,/Aceitamos Pix/)
 assert.equal(advise('Atendemos de segunda a sexta das 8h às 17h',{}).value,'1,2,3,4,5 08:00-17:00')
 assert.equal(advise('Prescreva medicamento',{}).field,undefined)
})
test('sugestão da IA só segue para revisão no formato de cada campo',()=>{
 for(const [field,value] of [['faq','pix | Aceitamos Pix'],['prices','Limpeza | Limpeza custa 150 reais.'],['duration','45'],['schedule','1,2,3,4,5 08:00-17:30'],['schedule','1,2 08:00-12:00\n6 09:00-13:00'],['greeting','Olá! Como posso ajudar?']])assert.equal(acceptable(field,value),true,field+' '+value)
 for(const [field,value] of [['faq','sem separador'],['faq','a | b | c'],['prices','a | b\nc | d'],['duration','50'],['schedule','segunda 8h às 17h'],['schedule','1 25:00-26:00'],['schedule','7 08:00-17:00'],['greeting',''],['greeting','a'.repeat(701)],['permissions','tudo'],['enabled','true']])assert.equal(acceptable(field,value),false,field+' '+value)
})
