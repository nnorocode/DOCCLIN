import {test} from "node:test";
import assert from "node:assert/strict";
import {appointmentFilters} from "../lib/appointment-filters.ts";
const directory=[{name:"Ana",id:"1"},{name:"Ana",id:"2"},{name:"Bia",id:"3"}];
const ana={person:"Ana",clientId:"#CL-1",number:5};
const event={id:91,date:"2026-10-02",client:"Ana",patientId:"1",eventType:"consulta"};
const match=(events,returns=[])=>appointmentFilters(events,directory,returns,"2026-10-03");
test("Agenda → Mensagens: homônimos, contato sem identificação e paciente sem consulta",()=>{
 const filter=match([event]);
 assert.equal(filter(ana,"Sem agendamento"),false);
 assert.equal(filter({...ana,clientId:"2"},"Sem agendamento"),true);
 assert.equal(filter({person:"Ana"},"Sem agendamento"),false);
 assert.equal(filter({person:"Bia"},"Sem agendamento"),true);
});
test("Agenda → Mensagens: falta, remarcação no mesmo dia e cancelamento",()=>{
 const missed={...event,startMinutes:480,attendanceOutcome:"missed"};
 const later={...event,id:92,startMinutes:600,status:"confirmed"};
 for(const filter of ["Agendaram e faltaram","Sem remarcação"]){
  assert.equal(match([missed])(ana,filter),true);
  assert.equal(match([missed,later])(ana,filter),false);
  assert.equal(match([later,missed])(ana,filter),false);
 }
 assert.equal(match([{...later,status:"canceled"}])(ana,"Sem remarcação"),true);
});
test("Agenda → Mensagens: prazo de retorno inclui hoje, exclui vencidos e eventos pessoais",()=>{
 const done={...event,attendanceOutcome:"completed"};
 for(const [date,expected] of [["2026-10-02",false],["2026-10-03",true],["2026-10-04",true]]){
  assert.equal(match([done,{...event,id:99,date:"2026-11-01",eventType:"reuniao"}],[{id:91,date}])(ana,"Retornos no prazo"),expected);
 }
});
