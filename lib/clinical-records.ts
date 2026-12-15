import { getSupabase } from "./supabase/client";
import { appStorage, flushStorage, refreshStorage, trackStorageWork } from "./local-store";
import { storeFiles,resolveFiles } from "./supabase/files";
import type { AnatomyState } from "../app/laboratorio/anatomia/page";

export type Coverage = { kind: "Particular" | "Plano"; insurer: string; category: string; authorization: string };
export type ClinicalEncounter = {
  payment?: import("./clinical-payment").ClinicalPayment;
  anatomy?: AnatomyState;
  anamnesisDetails?: Record<string, string>;
  order?: import("../app/inicio/ClinicalOrder").ClinicalOrderData;
  registeredAt?: string;
  id: string; date: string; appointmentId?: string; service: string; tooth: string; region: string;
  toothNotes?: Record<string, string>; toothSurfaces?: Record<string, string[]>; facialNotes?: Record<string, string>;
  observations: string; products: Array<{ name: string; lot: string; expiry: string; stockId?:string; quantity?:number }>;
  coverage: Coverage; amount: number; paymentMethod: string; installments: number; cardBrand: string;
  paymentStatus?: "pending" | "paid" | "cancelled"; returnDate: string; completedSteps: string[];
  paidDates?: Record<string, string>; cancelledInstallments?: number[];
};
export type TreatmentStep = { id: string; title: string; plannedDate: string; done: boolean };
export type ClinicalDocument = { id: string; logo?: string; kind: "Contrato" | "Consentimento" | "Receita" | "Atestado" | "Outro"; title: string; status: "Pendente" | "Enviado" | "Assinado" | "Rascunho" | "Emitido"; updatedAt: string; content?: string; service?: string; encounterId?: string; signedAt?: string; signedFile?:string; signedFileName?:string };
export type ClinicalRecord = {
  anamnesisHistory?: Array<{id:string;date:string;details:Record<string,string>;anamnesis:string;allergies:string[];conditions:string[];medicines:string[]}>;
  images?: Array<{id:string;mode:"dental"|"face"|"rx";kind:string;note:string;url:string;createdAt:string}>;
  prescriptionDrafts?: Record<string,string>;
  draft?: { payment?: import("./clinical-payment").ClinicalPaymentDraft; createdAt?: string; updatedAt: string; appointmentId?: string; service: string; serviceId?: string; observations: string; returnDate: string; paymentMethod: string; installments: string; cardBrand: string; amount: string; product?: string; lot?: string; expiry?: string; selectedSteps?: string[]; prescriptions?: Record<string,string>; order?: import("../app/inicio/ClinicalOrder").ClinicalOrderData };
  documentEmissions?: Array<{id:string;documentId:string;at:string;content:string;title:string;logo?:string}>;
  anatomyHistory?: Array<{id:string;date:string;mode:"dental"|"face";anatomy:AnatomyState}>;
  anatomy?: AnatomyState;
  anamnesisDetails?: Record<string, string>;
  patientId: string; patientName: string; allergies: string[]; conditions: string[]; medicines: string[];
  anamnesis: string; complementaryForm: string; planTitle: string; planEndDate: string;
  encounters: ClinicalEncounter[]; steps: TreatmentStep[]; documents: ClinicalDocument[];
  dentalNotes?: Record<string, string>; dentalSurfaces?: Record<string, string[]>; facialNotes?: Record<string, string>;
  mappedTeeth?: string[]; mappedRegions?: string[];
  coverage: Coverage;
};
const revisionKey=Symbol("clinicalRevision");
type RevisionContext={version:number};
function revisionOf(record:ClinicalRecord):RevisionContext{const target=record as ClinicalRecord & {[revisionKey]?:RevisionContext};return target[revisionKey] ?? (target[revisionKey]={version:0});}
function withRevision(record:ClinicalRecord,context:RevisionContext):ClinicalRecord{return Object.assign(record,{[revisionKey]:context});}
const writes = new Map<string,Promise<unknown>>();
function clinicalWrite<T>(key:string, action:()=>Promise<T>):Promise<T>{const work=(writes.get(key)??Promise.resolve()).catch(()=>{}).then(action);writes.set(key,work);void work.then(()=>{if(writes.get(key)===work)writes.delete(key);},()=>{if(writes.get(key)===work)writes.delete(key);});return trackStorageWork(work);}
const emptyCoverage = (): Coverage => ({ kind: "Particular", insurer: "", category: "", authorization: "" });
export function emptyClinicalRecord(patientId: string, patientName: string): ClinicalRecord {
  return { patientId, patientName, allergies: [], conditions: [], medicines: [], anamnesis: "", complementaryForm: "", planTitle: "", planEndDate: "", encounters: [], steps: [], documents: [], dentalNotes: {}, dentalSurfaces: {}, facialNotes: {}, mappedTeeth: [], mappedRegions: [], coverage: emptyCoverage() };
}
export async function loadClinicalRecord(businessId: string, patientId: string, patientName: string): Promise<ClinicalRecord> {
  const db = getSupabase();
  if (!db) {
    try { const stored = appStorage.getItem(`clinical-record:${businessId}:${patientId}`); if (stored) return JSON.parse(stored) as ClinicalRecord; } catch { /* Cadastro ainda não salvo. */ }
    return emptyClinicalRecord(patientId, patientName);
  }
  const { data, error } = await db.from("clinical_records").select("data,version").eq("business_id", businessId).eq("patient_id", patientId).maybeSingle();
  if (error) throw error;
  const record=data?.data ? await resolveFiles(data.data as ClinicalRecord,businessId) : emptyClinicalRecord(patientId, patientName);
  return withRevision(record,{version:data?.version??0});
}
export async function saveClinicalRecord(businessId: string, record: ClinicalRecord): Promise<void> {
  const db = getSupabase();
  if (!db) { appStorage.setItem(`clinical-record:${businessId}:${record.patientId}`, JSON.stringify(record)); if(typeof window!=="undefined")window.dispatchEvent(new Event("gest-clinical-record-saved")); return; }
  const snapshot=structuredClone(record),key=`${businessId}:${record.patientId}`,revision=revisionOf(record);
  await clinicalWrite(key,async()=>{
    const {data,error}=await db.rpc('save_clinical_record',{business:businessId,patient:record.patientId,document:await storeFiles(snapshot,businessId,"clinical"),expected_version:revision.version});
    if(error)throw new Error(error.message);revision.version=data.version;
    if(typeof window!=='undefined')window.dispatchEvent(new Event('gest-clinical-record-saved'));
  });
}

export async function finalizeClinicalEncounter(businessId:string,record:ClinicalRecord,encounter:ClinicalEncounter):Promise<{ record: ClinicalRecord; alreadyFinalized: boolean }>{
 const db=getSupabase();
 if(!db){const next={...record,draft:undefined,encounters:[encounter,...record.encounters]};await saveClinicalRecord(businessId,next);return { record: next, alreadyFinalized: false };}
 await flushStorage();
 const key=`${businessId}:${record.patientId}`,revision=revisionOf(record);
 if(!revision.version)await saveClinicalRecord(businessId,record);
 const result=await clinicalWrite(key,async()=>{
  const {data,error}=await db.rpc('finalize_encounter',{business:businessId,patient:record.patientId,document:await storeFiles(record,businessId,"clinical"),encounter,expected_version:revision.version});
  if(error)throw new Error(error.message);revision.version=data.version;
  return {
    record: withRevision(await resolveFiles(data.data as ClinicalRecord,businessId),revision),
    alreadyFinalized: data.already_finalized === true,
  };
 });
 try { await refreshStorage(); } catch { if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent("gest-app-toast",{detail:"Atendimento salvo. Recarregue para atualizar estoque e agenda."})); }
 if(typeof window!=='undefined'){window.dispatchEvent(new Event('gest-clinical-record-saved'));window.dispatchEvent(new Event('gest-finance-refresh'));}
 return result;
}

export function clinicalAlerts(record: ClinicalRecord): string[] {
  const affirmative = Object.entries(record.anamnesisDetails ?? {}).filter(([key, value]) => value === "Sim" && /alergia|hipertensão|diabetes|doença|coagulação|epilepsia|gestação|uso de|problema com anestesia|dispositivo implantado/i.test(key)).map(([key]) => key);
  return [...new Set([...record.allergies.filter(value => !/nenhuma/i.test(value)), ...record.conditions, ...record.medicines.map(value => `Medicamento: ${value}`), ...affirmative])];
}
export async function listClinicalRecords(businessId: string): Promise<ClinicalRecord[]> {
  const db = getSupabase();
  if (!db) {
    const records=new Map<string,ClinicalRecord>();
    for(const key of appStorage.keys()) if(key.startsWith(`clinical-record:${businessId}:`)){
      try{const value=JSON.parse(appStorage.getItem(key)??"null") as ClinicalRecord|null;if(value?.patientId&&Array.isArray(value.encounters))records.set(value.patientId,value);}catch{}
    }
    return [...records.values()];
  }
  const { data, error } = await db.from("clinical_records").select("data,version").eq("business_id", businessId).order("updated_at", { ascending: false }).limit(500);
  if (error) throw error;
  return await Promise.all((data ?? []).map((row) => resolveFiles(row.data as ClinicalRecord,businessId).then(record=>withRevision(record,{version:row.version}))));
}
