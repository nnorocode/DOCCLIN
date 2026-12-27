import test from 'node:test'
import assert from 'node:assert/strict'
import {suggestTraining} from '../lib/reception-draft.ts'
const row=['1','Limpeza','Serviço','','R$ 125,00','Ativo']
const visit={service:'Limpeza',date:'2027-02-02',eventType:'consulta',responsible:'Ana',client:'Paciente privado',startMinutes:480}
const date='2027-01-01'
test('sugere cadastro e preço válido sem copiar dados do paciente ou horários ocupados',()=>{
 const draft=suggestTraining({name:'Clínica Azul',address:'Rua A',city:'Manaus'},[row,row],[visit],date)
 assert.match(draft.greeting,/Clínica Azul/)
 assert.match(draft.faq,/Rua A, Manaus/)
 assert.equal(draft.prices,'Limpeza | Limpeza custa R$ 125,00.')
 assert.equal(draft.professional,'Ana')
 assert.equal(draft.schedule,'')
 assert.ok(!JSON.stringify(draft).includes('Paciente privado'))
})
test('omite preços conflitantes, profissionais ambíguos, inativos e produtos',()=>{
 const draft=suggestTraining({},[row,[...row.slice(0,4),'R$ 150,00','Ativo'],['2','A','Produto','','10,00','Ativo'],['3','Outro','Serviço','','20,00','Inativo']],[visit,{...visit,responsible:'Bia'}],date)
 assert.equal(draft.service,'Limpeza')
 for(const k of ['prices','professional','faq','greeting','schedule'])assert.equal(draft[k],'')
})
test('consulta futura identifica serviço e responsável sem usar título ou eventos cancelados',()=>{
 const draft=suggestTraining({},[],[visit,{...visit,status:'canceled',service:'Outra'}],date)
 assert.equal(draft.service,'Limpeza')
 assert.equal(draft.professional,'Ana')
 assert.ok(Object.values(suggestTraining({},[],[],date)).every(x=>!x))
})
