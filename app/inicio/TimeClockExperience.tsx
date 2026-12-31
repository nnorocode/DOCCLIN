"use client";
import { appScaleOf } from "../../lib/app-scale";
import {clockPosition} from "../../lib/clock-position";
import { appStorage, isRemoteStorage, flushStorage } from "../../lib/local-store";
import { usePersistentState } from '../../lib/use-persistent-state';

import { getSupabase } from "../../lib/supabase/client";
import { useEffect, useRef, useState } from "react";
import { CalendarDays, CheckCircle2, CircleHelp, Clock3, Edit3, MapPin, Plus, Smartphone, Trash2, UsersRound, X } from "lucide-react";
import { ClientSelect, StandardModuleTop } from "./ClientsExperience";
import ScrollableTabBar from "./ScrollableTabBar";
import { InformativeMetricCardPreview } from "../laboratorio/page";
import TutorialStoryboard from "./TutorialStoryboard";
import { useAccess } from "./AccessControl";
import { canWrite } from "../../lib/access-control";

export type ClockWorker = { id: string; name: string; phone: string; start: string; end: string; device?: string };
export type ClockRecord = { id: string; workerId: string; type: "entrada" | "saída"; at: string; distance: number };
export type ClockState = { workers: ClockWorker[]; records: ClockRecord[]; place: { name: string; address: string; latitude: number | null; longitude: number | null; radius: number } };
export function countLateDays(records: ClockRecord[], workerId: string, start: string): number {
 const first=new Map<string,ClockRecord>();
 for(const record of [...records].sort((a,b)=>a.at.localeCompare(b.at)))if(record.workerId===workerId && record.type==="entrada"){const day=new Date(record.at).toLocaleDateString("pt-BR");if(!first.has(day))first.set(day,record);}
 return [...first.values()].filter(record=>new Date(record.at).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit",hour12:false})>start).length;
}
export const clockStorageKey = "gest-time-clock";
export const initialClockState: ClockState = {
  workers: [],
  records: [],
  place: { name: "Bella Gestão", address: "", latitude: null, longitude: null, radius: 150 },
};

export function readClockState(): ClockState {
  if (typeof window === "undefined") return initialClockState;
  try {
    const saved = JSON.parse(appStorage.getItem(clockStorageKey) || "null");
    if (saved && Array.isArray(saved.workers) && Array.isArray(saved.records) && saved.place && typeof saved.place.name === "string" && Number.isFinite(saved.place.radius)) return { ...saved, workers: saved.workers.filter((worker: ClockWorker) => worker && [worker.id,worker.name,worker.phone,worker.start,worker.end].every((field) => typeof field === "string")), records: saved.records.filter((record: ClockRecord) => record && typeof record.id === "string" && typeof record.workerId === "string" && ["entrada","saída"].includes(record.type) && Number.isFinite(Date.parse(record.at)) && Number.isFinite(record.distance)), place: { ...saved.place, address: typeof saved.place.address === "string" ? saved.place.address : "", latitude: Number.isFinite(saved.place.latitude) && Math.abs(saved.place.latitude) <= 90 ? saved.place.latitude : null, longitude: Number.isFinite(saved.place.longitude) && Math.abs(saved.place.longitude) <= 180 ? saved.place.longitude : null, radius: Math.max(20,Math.min(1000,saved.place.radius)) } };
  } catch { /* Invalid local state falls back to initial data. */ }
  return isRemoteStorage() ? { ...initialClockState, workers: [], records: [],place:{...initialClockState.place,name:"Estabelecimento"} } : initialClockState;
}

const dayKey = (at: string) => new Date(at).toLocaleDateString("pt-BR");
const timeLabel = (at: string) => new Date(at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const dateLabel = (at: string) => new Date(at).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
const distanceMeters = (aLat: number, aLon: number, bLat: number, bLon: number) => {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLon = (bLon - aLon) * rad;
  const value = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
};

function ClockLocationMap({ latitude, longitude, radius, onPick }: { latitude: number | null; longitude: number | null; radius: number; onPick: (latitude: number, longitude: number) => void }) {
  const [zoom, setZoom] = useState(16);
  const mapLat = latitude ?? -3.1190;
  const mapLon = longitude ?? -60.0217;
  const scale = 2 ** zoom;
  const centerX = ((mapLon + 180) / 360) * scale;
  const sin = Math.sin(mapLat * Math.PI / 180);
  const centerY = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale;
  const baseX = Math.floor(centerX);
  const baseY = Math.floor(centerY);
  const metersPerPixel = Math.cos(mapLat * Math.PI / 180) * 156543.03392 / scale;
  const tiles = Array.from({ length: 25 }, (_, index) => ({ x: baseX + (index % 5) - 2, y: baseY + Math.floor(index / 5) - 2 }));
  const selectOnMap = (event: React.MouseEvent<HTMLButtonElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const tile = 256 * appScaleOf(event.currentTarget);
    const x = centerX + (event.clientX - bounds.left - bounds.width / 2) / tile;
    const y = centerY + (event.clientY - bounds.top - bounds.height / 2) / tile;
    const selectedLon = x / scale * 360 - 180;
    const selectedLat = Math.atan(Math.sinh(Math.PI * (1 - 2 * y / scale))) * 180 / Math.PI;
    onPick(selectedLat, selectedLon);
  };
  return <div className="clock-map-wrap"><div className="clock-map" aria-label="Mapa para definir o local de marcação do ponto">
    {tiles.map(({ x, y }) => <img key={`${zoom}-${x}-${y}`} alt="" draggable={false} loading="lazy" src={`https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`} style={{ left: `calc(50% + ${(x - centerX) * 256}px)`, top: `calc(50% + ${(y - centerY) * 256}px)` }} />)}
    {latitude !== null && longitude !== null ? <><span className="clock-map-radius" style={{ width: Math.max(26, Math.min(600, radius / metersPerPixel * 2)), height: Math.max(26, Math.min(600, radius / metersPerPixel * 2)) }} /><span className="clock-map-pin"><MapPin size={24} fill="currentColor" /></span></> : null}
    <button type="button" className="clock-map-pick" aria-label="Clique no mapa para definir o centro do ponto" onClick={selectOnMap} />
    <div className="clock-map-zoom"><button type="button" aria-label="Aproximar mapa" onClick={() => setZoom((value) => Math.min(19, value + 1))}>+</button><button type="button" aria-label="Afastar mapa" onClick={() => setZoom((value) => Math.max(12, value - 1))}>−</button></div>
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="clock-map-credit">© OpenStreetMap contributors</a>
  </div><small>Clique no mapa para posicionar o centro. Use +/− para ajustar a precisão visual.</small></div>;
}

export default function TimeClockExperience() {
  const access = useAccess();
  const [savedState, setState] = usePersistentState<ClockState>(clockStorageKey, readClockState);
  const [serverState, setServerState] = useState<ClockState | null>(null);
  const state = isRemoteStorage() ? { ...savedState, workers: (serverState?.workers ?? []).map(worker => { const schedule=savedState.workers.find(row => row.id===worker.id); return schedule ? {...worker,start:schedule.start,end:schedule.end,phone:schedule.phone} : worker; }), records: serverState?.records ?? [], place: access.manage ? savedState.place : serverState?.place ?? savedState.place } : savedState;
  // "Registrar ponto" pode ser desligado sem tirar a visualização.
  const canMark = canWrite(access.member, "time_clock", "create");
  const markRequest = useRef<string | null>(null);
  const loadClock = async () => { if (!isRemoteStorage() || !access.member) return; const {data,error}=await getSupabase()!.rpc("clock_state",{business:access.member.businessId}); if(error)throw new Error(error.message); setServerState(data); };
  useEffect(() => { void loadClock().catch(cause => setFeedback(cause.message)); },[access.member?.businessId]);
  const [tab, setTab] = useState(access.manage ? "Visão geral" : "Marcação de pontos");
  const [workerId, setWorkerId] = useState("1");
  const [start, setStart] = useState("08:00");
  const [end, setEnd] = useState("17:00");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const findAddress = async () => {
    if (!state.place.address.trim()) { setFeedback("Informe o endereço completo para localizar no mapa."); return; }
    setBusy(true); setFeedback("");
    try {
      const response = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(state.place.address)}`, { headers: { "Accept-Language": "pt-BR" } });
      if (!response.ok) throw new Error("Busca indisponível");
      const results = await response.json() as Array<{ lat: string; lon: string }>;
      if (!results.length) { setFeedback("Endereço não encontrado. Complete com cidade e estado ou marque o local no mapa."); return; }
      setState((current) => ({ ...current, place: { ...current.place, latitude: Number(results[0].lat), longitude: Number(results[0].lon) } }));
      setFeedback("Endereço localizado. Confira e ajuste o ponto no mapa antes de usar.");
    } catch { setFeedback("A busca do mapa está indisponível. Você ainda pode escolher o ponto manualmente."); }
    finally { setBusy(false); }
  };
  useEffect(() => { setWorkerId(isRemoteStorage() ? access.member?.id ?? "" : state.workers[0]?.id || ""); }, [access.member?.id, serverState]);
  const tutorialUser = access.member?.userId ?? access.member?.id;
  useEffect(() => {
    if (!tutorialUser) return;
    let mounted = true;
    setTutorialOpen(false);
    async function firstVisit() {
      if (isRemoteStorage()) {
        const { data, error } = await getSupabase()!.rpc("claim_clock_tutorial");
        if (error) throw error;
        if (mounted && data === true) setTutorialOpen(true);
      } else {
        const key = "docclin-clock-seen-" + tutorialUser;
        if (!localStorage.getItem(key)) {
          localStorage.setItem(key, "1");
          setTutorialOpen(true);
        }
      }
    }
    const task = window.setTimeout(() => void firstVisit().catch(() => {
      if (mounted) setFeedback("Tutorial disponível em Como funciona.");
    }), 0);
    return () => { mounted = false; window.clearTimeout(task); };
  }, [tutorialUser]);
  const closeTutorial = () => setTutorialOpen(false);
  const selected = state.workers.find((worker) => worker.id === workerId);
  const today = new Date().toLocaleDateString("pt-BR");
  const todayRecords = state.records.filter((record) => dayKey(record.at) === today);
  const inside = state.records.filter((record) => record.type === "entrada" && !state.records.some((other) => other.workerId === record.workerId && other.type === "saída" && other.at > record.at));
  const getPosition = () => new Promise<GeolocationPosition>((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error("Este aparelho não oferece localização.")); return; }
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
  });
  const setPlacePosition = async () => {
    setBusy(true); setFeedback("");
    try { const position = await getPosition(); setState((current) => ({ ...current, place: { ...current.place, latitude: position.coords.latitude, longitude: position.coords.longitude } })); setFeedback("Local do estabelecimento definido a partir da localização atual."); }
    catch { setFeedback("Não foi possível obter a localização. Ative a permissão do navegador e tente novamente."); }
    finally { setBusy(false); }
  };
  const registerDevice = async () => {
    if (!selected) return;
    let device = appStorage.getItem("gest-clock-device");
    if (!device) { device = crypto.randomUUID(); appStorage.setItem("gest-clock-device", device); }
    if (isRemoteStorage()) { if (selected.id !== access.member?.id) { setFeedback("Cada pessoa deve vincular o navegador usando a própria conta."); return; } try { const {error}=await getSupabase()!.rpc("bind_clock_device",{business:access.member.businessId,device}); if(error)throw new Error(error.message); await loadClock(); } catch(cause) { setFeedback(cause instanceof Error ? cause.message : "Falha ao vincular navegador."); return; } } else setState((current) => ({ ...current, workers: current.workers.map((worker) => worker.id === selected.id ? { ...worker, device } : worker) }));
    setFeedback(`Este navegador foi vinculado a ${selected.name}.`);
  };
  const locating = useRef<AbortController | null>(null);
  useEffect(()=>()=>locating.current?.abort(),[access.member?.id,tab]);
  const locate = (signal:AbortSignal) => {
    const {latitude,longitude,radius}=state.place;
    return clockPosition(navigator.geolocation,radius,setFeedback,signal,coords =>
      latitude===null || longitude===null ? null : distanceMeters(coords.latitude,coords.longitude,latitude,longitude), access.member?.businessId);
  };
  const testPosition = async () => {
    if (busy || locating.current) return;
    locating.current = new AbortController();
    setBusy(true);
    try {
      const {coords}=await locate(locating.current.signal);
      const {latitude,longitude,radius}=state.place;
      const distance=latitude===null || longitude===null ? null : distanceMeters(coords.latitude,coords.longitude,latitude,longitude);
      const result = distance === null ? "Local da clínica ainda não configurado." :
        distance <= radius ? "Localização dentro do raio permitido." : "Localização fora do raio permitido.";
      setFeedback(result + " Nenhum ponto foi registrado.");
    } catch (e) {if (!locating.current?.signal.aborted) setFeedback(e instanceof Error ? e.message : "Localização indisponível.");}
    finally { locating.current=null;setBusy(false); }
  };
  const mark = async () => {
    if (busy || locating.current) return;
    if (!selected) { setFeedback("Selecione um funcionário."); return; }
    if (state.place.latitude === null || state.place.longitude === null) { setFeedback("Defina primeiro a localização do estabelecimento na aba Configuração."); return; }
    if (!selected.device || !appStorage.getItem("gest-clock-device") || (!isRemoteStorage() && selected.device !== appStorage.getItem("gest-clock-device"))) { setFeedback("Clique em Vincular este aparelho. Se outro navegador já estiver vinculado, peça ao administrador para liberá-lo em Pessoas."); return; }
    setBusy(true); setFeedback("");
    try {
      locating.current = new AbortController();
      const position = await locate(locating.current.signal);
      if (locating.current.signal.aborted) return;
      setFeedback("Registrando ponto…");
      if (isRemoteStorage()) {
        if(selected.id!==access.member?.id)throw new Error("Registre o ponto apenas pela sua própria conta.");
        await flushStorage(); markRequest.current ??= crypto.randomUUID();
        const {data,error}=await getSupabase()!.rpc("mark_clock",{business:access.member.businessId,request_id:markRequest.current,device:appStorage.getItem("gest-clock-device"),latitude:position.coords.latitude,longitude:position.coords.longitude,accuracy:position.coords.accuracy});
        if(error)throw new Error(error.message); markRequest.current=null; await loadClock(); setFeedback(`${data.type === "entrada" ? "Entrada" : "Saída"} registrada às ${timeLabel(data.at)}.`); return;
      }
      const distance = Math.round(distanceMeters(position.coords.latitude, position.coords.longitude, state.place.latitude, state.place.longitude));
      if (distance > state.place.radius) { setFeedback(`Fora do raio permitido: ${distance} m do estabelecimento. Limite: ${state.place.radius} m.`); return; }
      const last = state.records.filter((record) => record.workerId === selected.id).at(-1);
      const type = last?.type === "entrada" ? "saída" : "entrada";
      const at = new Date().toISOString();
      setState((current) => ({ ...current, records: [...current.records, { id: crypto.randomUUID(), workerId: selected.id, type, at, distance }] }));
      await flushStorage();
      setFeedback(`${type === "entrada" ? "Entrada" : "Saída"} registrada às ${timeLabel(at)}.`);
    } catch (cause) { if (!locating.current?.signal.aborted) setFeedback(cause instanceof Error ? cause.message : "Não foi possível confirmar sua posição. Autorize a localização e tente novamente."); }
    finally { locating.current = null; setBusy(false); }
  };
  const choices = state.workers.map(worker => {
    const duplicate = state.workers.some(other => other.id !== worker.id && other.name === worker.name);
    const email = access.members.find(member => member.id === worker.id)?.email;
    return {worker, label: duplicate ? worker.name + " · " + (email || worker.id) : worker.name};
  });
  const chosen = choices.find(item => item.worker.id === editingId);
  const selectSchedule = (worker?: ClockWorker) => {
    setEditingId(worker?.id ?? null);
    setStart(worker?.start ?? "08:00");
    setEnd(worker?.end ?? "17:00");
    setFeedback("");
  };
  const saveSchedule = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!access.manage || !chosen || busy) return;
    if (!start || !end || start === end) {
      setFeedback("Informe horários diferentes para entrada e saída.");
      return;
    }
    const {worker} = chosen;
    setBusy(true);
    try {
      setState(current => {
        const existing = current.workers.find(row => row.id === worker.id);
        const updated = { ...(existing ?? {id:worker.id, name:worker.name, phone:worker.phone ?? ""}), start, end };
        return {...current, workers: [...current.workers.filter(row => row.id !== worker.id), updated]};
      });
      await flushStorage();
      await loadClock();
      setFeedback("Horário de " + worker.name + " salvo.");
    } catch {
      setFeedback("Não foi possível salvar o horário. Recarregue a página e tente novamente.");
    } finally { setBusy(false); }
  };
  const workedDays = (id: string) => new Set(state.records.filter((record) => record.workerId === id && record.type === "entrada").map((record) => dayKey(record.at))).size;
  const lateDays = (worker: ClockWorker) => countLateDays(state.records,worker.id,worker.start);
  if (!access.manage && !isRemoteStorage()) return <section className="clock-page"><StandardModuleTop title="Ponto digital" help="Seu registro individual de entrada e saída.">{null}</StandardModuleTop><article className="v2-card clock-panel"><h2>Meu ponto · {access.member?.name}</h2><p>Seu acesso não permite cadastrar pessoas ou alterar o local de marcação.</p><p>O registro individual pelo celular será habilitado após o vínculo seguro do funcionário no Supabase. Nenhuma marcação de outra pessoa é disponibilizada neste perfil.</p></article></section>;
  return <section className="clock-page">
    <StandardModuleTop title="Ponto digital" help="Configure a equipe, o local e os horários; acompanhe entradas e saídas." action={<div className="clock-top-actions"><button type="button" className="purchase-tutorial-link" onClick={() => setTutorialOpen(true)}><CircleHelp size={15} />Como funciona</button>{access.manage && <button type="button" className="lab-create-activity" onClick={() => {selectSchedule();setTab("Pessoas");}}><Plus size={16} />Cadastrar horário</button>}</div>}>
      <InformativeMetricCardPreview tone="blue" icon={UsersRound} title="Pessoas cadastradas" value={String(state.workers.length)} change="Equipe vinculada" />
      <InformativeMetricCardPreview tone="teal" icon={Clock3} title="Entradas hoje" value={String(todayRecords.filter((record) => record.type === "entrada").length)} change="Registros de entrada" />
      <InformativeMetricCardPreview tone="violet" icon={CheckCircle2} title="No estabelecimento" value={String(inside.length)} change="Pessoas presentes" />
      <InformativeMetricCardPreview tone="amber" icon={MapPin} title="Raio permitido" value={`${state.place.radius} m`} change={state.place.latitude === null ? "Local pendente" : "Local configurado"} />
    </StandardModuleTop>
    <ScrollableTabBar className="clock-tabs settings-modern-tabs" label="Áreas do controle de ponto">{(access.manage ? ["Visão geral", "Pessoas", "Marcação de pontos", "Configuração"] : ["Visão geral", "Marcação de pontos"]).map((item) => <button type="button" key={item} className={tab === item ? "active" : ""} onClick={() => { setTab(item); setFeedback(""); }}>{item === "Visão geral" ? <CalendarDays size={15} /> : item === "Marcação de pontos" ? <Clock3 size={15} /> : item === "Pessoas" ? <UsersRound size={15} /> : <MapPin size={15} />}{item}</button>)}</ScrollableTabBar>
    {feedback ? <p role="status" className="clock-feedback">{feedback}</p> : null}
    {tab === "Visão geral" ? <div className="clock-layout"><article className="v2-card clock-panel"><h2>Jornada da equipe</h2><div className="clock-worker-list">{state.workers.map((worker, index) => <div key={worker.id}><span className="clock-worker-number"><i>{index + 1}</i><span><strong>{worker.name}</strong><small>{worker.start}–{worker.end} · {workedDays(worker.id)} dias trabalhados · {lateDays(worker)} com atraso</small></span></span><b className={inside.some((record) => record.workerId === worker.id) ? "clock-present" : ""}>{inside.some((record) => record.workerId === worker.id) ? "Presente" : "Fora"}</b></div>)}</div></article><article className="v2-card clock-panel"><h2>Registros recentes</h2><div className="clock-worker-list">{state.records.length ? [...state.records].reverse().slice(0, 12).map((record) => <div key={record.id}><span><strong>{state.workers.find((worker) => worker.id === record.workerId)?.name || "Pessoa removida"}</strong><small>{dateLabel(record.at)} · {timeLabel(record.at)} · {record.distance} m</small></span><b className={record.type === "entrada" ? "clock-present" : ""}>{record.type}</b></div>) : <p>Nenhum ponto registrado ainda.</p>}</div></article></div> : null}
    {tab === "Marcação de pontos" ? <article className="v2-card clock-panel clock-mobile-card"><i className="clock-large-icon"><Smartphone size={28} /></i><h2>Marcar ponto neste aparelho</h2><p>Vincule o aparelho e permita a localização quando o navegador pedir. Você pode testar a localização sem registrar o ponto.</p><ClientSelect compact label="Funcionário" value={selected?.name || "Selecione"} onChange={(value) => setWorkerId(state.workers.find((worker) => worker.name === value)?.id || "")} options={state.workers.map((worker) => worker.name)} /><div className="clock-actions"><button type="button" className="clock-secondary" onClick={registerDevice} disabled={!selected}><Smartphone size={16} />Vincular este aparelho</button><button type="button" className="clock-secondary" disabled={busy} onClick={testPosition}><MapPin size={16}/>Permitir e testar localização</button><button type="button" className="lab-create-activity" onClick={mark} disabled={busy || !selected || !canMark}><Clock3 size={16} />{state.records.filter((record) => record.workerId === workerId).at(-1)?.type === "entrada" ? "Registrar saída" : "Registrar entrada"}</button></div>{!canMark && <small>Seu acesso permite só consultar o ponto. Para registrar, fale com o administrador.</small>}<small>Localização configurada: {state.place.latitude === null ? "pendente" : `${state.place.name} · raio de ${state.place.radius} m`}</small></article> : null}
    {tab === "Pessoas" ? <div className="clock-layout"><form className="v2-card clock-panel clock-form" onSubmit={saveSchedule}>
      <h2>Cadastrar horário</h2>
      <ClientSelect compact label="Funcionário" value={chosen?.label ?? "Selecione um funcionário"}
        options={choices.map(item=>item.label)}
        onChange={label=>selectSchedule(choices.find(item=>item.label===label)?.worker)} />
      {!choices.length && serverState && <small>Adicione um funcionário em Configurações → Usuários e acessos.</small>}
      <div className="clock-time-grid"><label>Entrada<input type="time" value={start} onChange={(event) => setStart(event.target.value)} required /></label><label>Saída<input type="time" value={end} onChange={(event) => setEnd(event.target.value)} required /></label></div><button type="submit" className="lab-create-activity" disabled={!chosen || busy}><Plus size={16} />{busy ? "Salvando…" : "Salvar horário"}</button>
      {chosen && <button type="button" className="clock-secondary" onClick={()=>selectSchedule()}>Cancelar</button>}
    </form><article className="v2-card clock-panel"><h2>Horários e aparelhos</h2><div className="clock-worker-list">{state.workers.map((worker) => <div key={worker.id}><span><strong>{worker.name}</strong><small>{worker.start}–{worker.end} · {worker.device ? "aparelho vinculado" : "aparelho pendente"}</small></span><span className="clock-row-actions"><button type="button" aria-label={`Editar ${worker.name}`} title="Editar horário" onClick={() => selectSchedule(worker)}><Edit3 size={16} /></button><button type="button" aria-label={isRemoteStorage()?`Liberar navegador de ${worker.name}`:`Remover ${worker.name}`} title={isRemoteStorage()?"Liberar navegador":"Remover pessoa"} onClick={() => { if (isRemoteStorage()) { if (!window.confirm(`Liberar o navegador vinculado a ${worker.name}? O histórico será preservado.`)) return; void getSupabase()!.rpc("reset_clock_device",{business:access.member!.businessId,member:worker.id}).then(async ({error})=>{if(error)setFeedback(error.message);else {await loadClock();setFeedback("Navegador liberado. A pessoa pode vincular outro aparelho pela própria conta.");}}); return; } if (!window.confirm(`Remover ${worker.name} e seus registros de ponto?`)) return; setState((current) => ({ ...current, workers: current.workers.filter((item) => item.id !== worker.id), records: current.records.filter((record) => record.workerId !== worker.id) })); if (workerId === worker.id) setWorkerId(""); }}><Trash2 size={16} /></button></span></div>)}</div></article></div> : null}
    {tab === "Configuração" ? <article className="v2-card clock-panel clock-form clock-place-form"><h2>Local de marcação do ponto</h2><p>Cadastre o endereço, confira o centro no mapa e defina o raio permitido. A posição será verificada ao registrar entrada ou saída.</p><label>Nome do estabelecimento<input value={state.place.name} onChange={(event) => setState((current) => ({ ...current, place: { ...current.place, name: event.target.value } }))} /></label><label>Endereço completo<input value={state.place.address} onChange={(event) => setState((current) => ({ ...current, place: { ...current.place, address: event.target.value } }))} placeholder="Rua, número, bairro, cidade e estado" /></label><div className="clock-actions"><button type="button" className="clock-secondary" onClick={findAddress} disabled={busy}>Buscar endereço</button><button type="button" className="clock-secondary" onClick={setPlacePosition} disabled={busy}><MapPin size={16} />Usar minha localização</button></div><ClockLocationMap latitude={state.place.latitude} longitude={state.place.longitude} radius={state.place.radius} onPick={(latitude, longitude) => { setState((current) => ({ ...current, place: { ...current.place, latitude, longitude } })); setFeedback("Centro do ponto definido no mapa."); }} /><label>Raio permitido em metros<input type="number" min="20" max="1000" value={state.place.radius} onChange={(event) => setState((current) => ({ ...current, place: { ...current.place, radius: Math.max(20, Math.min(1000, Number(event.target.value) || 20)) } }))} /></label><small>{state.place.latitude === null ? "Localização ainda não definida" : `Centro: ${state.place.latitude.toFixed(5)}, ${state.place.longitude?.toFixed(5)} · raio de ${state.place.radius} m`}</small><small>A busca de endereço e os mapas usam OpenStreetMap. Não inclua dados confidenciais na pesquisa.</small></article> : null}
    {tutorialOpen ? <div className="purchase-tutorial-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeTutorial(); }}><section className="purchase-tutorial-dialog purchase-story-dialog" role="dialog" aria-modal="true" aria-labelledby="clock-tutorial-title"><header><span><CircleHelp size={18} /></span><button type="button" aria-label="Fechar tutorial" onClick={closeTutorial}><X size={18} /></button></header><h2 id="clock-tutorial-title" className="purchase-story-title">Como funciona o Ponto</h2><TutorialStoryboard kind="ponto" /><footer><button type="button" className="lab-create-activity" onClick={closeTutorial}>Entendi, continuar</button></footer></section></div> : null}
  </section>;
}
