"use client";
import { checkCapacity } from "../../lib/supabase/capacity";
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AccessContext } from "./AccessContext";
import { ChevronDown, ShieldCheck, Users, Plus } from "lucide-react";
import { ClientSelect } from "./ClientsExperience";
import { commonModules, actions, actionsFor, canWrite, appModules, canAccess, canManageAccess, defaultPermissions, roleLabels, validatePermissions, type AccessRole, type BusinessMember, type ModulePermissions } from "../../lib/access-control";
import { appStorage, setStorageScope, connectStorage, flushStorage } from "../../lib/local-store";
import { businessStorage, watchLiveData } from "../../lib/supabase/storage";
import { clearFileCache } from '../../lib/supabase/files';
import { clearLocalAuthSession, demoAllowed, getSupabase, supabaseConfigured } from "../../lib/supabase/client";

const demoMembers: BusinessMember[] = [
  { id: "owner", businessId: "demo", name: "Mariana Oliveira", email: "mariana@bellagestao.com.br", role: "owner", active: true, permissions: defaultPermissions("owner") },
  { id: "admin", businessId: "demo", name: "Administrador", email: "admin@exemplo.com", role: "admin", active: true, permissions: defaultPermissions("admin") },
  { id: "reception", businessId: "demo", name: "Recepção", email: "recepcao@exemplo.com", role: "reception", active: true, permissions: defaultPermissions("reception") },
  { id: "employee", businessId: "demo", name: "Funcionário", email: "funcionario@exemplo.com", role: "employee", active: true, permissions: defaultPermissions("employee") },
];
export function useAccess() { const value = useContext(AccessContext); if (!value) throw new Error("Contexto de acesso indisponível."); return value; }
export function AccessProvider({ children }: { children: ReactNode }) {
  const [member, setMember] = useState<BusinessMember | null>(null);
  const [members, setMembers] = useState<BusinessMember[]>([]);
  const [businesses, setBusinesses] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestId = useRef(0);
  const established = useRef(false);
  const currentBusiness = useRef<string | undefined>(undefined);
  const permissionSnapshot = useRef<string | undefined>(undefined);
  const storageIdentity = useRef<string | undefined>(undefined);
  const mode = supabaseConfigured ? "supabase" : "demo";
  const load = async (businessId?: string, showLoading = true) => {
    const request = ++requestId.current;
    if (!established.current || (businessId && showLoading)) setLoading(true);
    setError("");
    try {
      const db = getSupabase();
      if (!db) return;
      const { data: { user }, error: authError } = await db.auth.getUser();
      if (authError || !user) { if (request === requestId.current) { connectStorage(null); storageIdentity.current = undefined; setStorageScope("signed-out","none"); setMember(null); setMembers([]); } return; }
      const { data: memberships, error: membershipError } = await db.from("business_members").select("*, businesses(name,status,trial_ends_at)").eq("user_id", user.id);
      if (membershipError) throw membershipError;
      const rows = (memberships ?? []).filter(row => row.active === true);
      const current = rows.find((row) => row.business_id === (businessId ?? currentBusiness.current)) ?? rows[0];
      if (!current) {
        if (request !== requestId.current) return;
        clearAccess();
        setError(memberships?.some(row => row.active === false)
          ? "Seu acesso a esta clínica foi removido. Fale com o administrador."
          : "Sua conta ainda não está vinculada a uma clínica. Solicite acesso ao administrador.");
        return;
      }
      const business = current.businesses;
      if (business?.status !== 'approved' || (business.trial_ends_at && Date.parse(business.trial_ends_at) <= Date.now())) {
        if (request !== requestId.current) return;
        clearAccess();
        setError(business?.status === 'pending'
          ? "Seu cadastro foi recebido. A clínica aguarda aprovação da equipe DOCCLIN."
          : business?.status === 'approved'
            ? "O período de acesso da clínica terminou. Fale com a administração."
            : "O acesso à clínica está indisponível. Fale com a administração.");
        return;
      }
      const { data: grants, error: grantsError } = await db.from("module_permissions").select("*").eq("business_id", current.business_id);
      if (grantsError) throw grantsError;
      const normalize = (row: typeof current): BusinessMember => ({ id: row.id, userId: row.user_id, businessId: row.business_id, name: row.display_name, email: row.email, role: row.role, active: row.active, permissions: (row.role === "owner" || row.role === "admin") ? defaultPermissions(row.role) : Object.fromEntries((grants ?? []).filter((grant) => grant.member_id === row.id).map((grant) => [grant.module, grant.allowed === true])) });
      const activeMember = normalize(current);
      const {data:options,error:optionsError}=await db.rpc("own_options",{business:current.business_id});
      if(optionsError?.code==="P4010"){
        if(request===requestId.current){clearLocalAuthSession();connectStorage(null);setMember(null);window.location.assign("/entrar");}
        return;
      }
      activeMember.photo=options?.photo;
      const { data: colleagues, error: colleaguesError } = await db.from("business_members").select("*").eq("business_id", current.business_id);
      if (colleaguesError) throw colleaguesError;
      const identity = `${current.business_id}:${user.id}`;
      if (request !== requestId.current) return;
      const previousIdentity = storageIdentity.current;
      const fingerprint = JSON.stringify([activeMember.role,validatePermissions(activeMember.permissions)]);
      if (previousIdentity !== identity || permissionSnapshot.current !== fingerprint) {
        if (previousIdentity !== identity) await flushStorage();
        else {
          // Close immediately so no revoked records or pending writes remain available.
          connectStorage(null);
          setMember(null);
          setLoading(true);
        }
        clearFileCache();
        const storage = businessStorage(current.business_id);
        await storage.hydrate();
        if (request !== requestId.current) { storage.close(); return; }
        setStorageScope(current.business_id, user.id);
        connectStorage(storage);
        watchLiveData(storage, current.business_id, {
          agenda: canAccess(activeMember, 'Agenda'),
          tasks: canAccess(activeMember, 'Tarefas'),
          support: canAccess(activeMember, 'Atendimento'),
          crm: canAccess(activeMember, 'CRM'),
        });
        storageIdentity.current = identity;
        permissionSnapshot.current = fingerprint;
      }
      if (request !== requestId.current) return;
      setStorageScope(current.business_id, user.id);
      currentBusiness.current = current.business_id;
      established.current = true;
      setMember(activeMember); setMembers((colleagues ?? []).map(normalize));
      setBusinesses(rows.map((row) => ({ id: row.business_id, name: row.businesses?.name ?? "Empreendimento" })));
    } catch { if (request === requestId.current) { clearAccess(); setError("Não foi possível carregar suas permissões. Entre novamente ou contate o administrador."); } }
    finally { if (request === requestId.current) setLoading(false); }
  };
  function clearAccess() {
    connectStorage(null);
    storageIdentity.current = undefined;
    permissionSnapshot.current = undefined;
    clearFileCache();
    setStorageScope("signed-out","none");
    setMember(null);
    setMembers([]);
    setBusinesses([]);
  }
  const memberId = member?.id;
  useEffect(() => {
    if (!supabaseConfigured || !memberId) return;
    const db = getSupabase()!;
    let closed = false;
    const channel = db.channel(`membership:${memberId}`)
      .on("postgres_changes", {
        event: "UPDATE", schema: "public", table: "business_members", filter: `id=eq.${memberId}`
      }, ({new: row}) => {
        if (closed || row.id !== memberId) return;
        if (row.active === false) {
          ++requestId.current;
          clearAccess();
          setLoading(false);
          setError("Seu acesso a esta clínica foi removido. Fale com o administrador.");
        } else void load();
      }).subscribe(status => {
        // Recheck after connecting or reconnecting to cover missed changes.
        if (!closed && status === "SUBSCRIBED") void load();
      });
    return () => { closed = true; void db.removeChannel(channel); };
  }, [memberId]);
  useEffect(() => {
    if (!supabaseConfigured) {
      if (!demoAllowed) { setMember(null); setMembers([]); setError("Configure o acesso seguro antes de utilizar o aplicativo."); setLoading(false); return; }
      setStorageScope("demo", "owner");
      let saved = demoMembers;
      try { const value = JSON.parse(appStorage.getItem("gest-demo-members") ?? "null"); if (Array.isArray(value)) saved = value.filter((row) => row && typeof row.id === "string" && typeof row.name === "string" && typeof row.email === "string" && row.role in roleLabels).map((row) => ({ ...row, businessId: "demo", active: row.active === true, permissions: validatePermissions(row.permissions) })); } catch { /* Perfis padrão. */ }
      if (!saved.some((row) => row.id === "owner" && row.role === "owner" && row.active)) saved = demoMembers;
      setMembers(saved); setMember(saved.find((row) => row.id === "owner")!); setBusinesses([{ id: "demo", name: "Bella Gestão" }]); setLoading(false);
      return;
    }
    void load();
    let cleanup = () => {};
    try { const subscription = getSupabase()!.auth.onAuthStateChange(() => { window.setTimeout(() => void load(), 0); }); cleanup = () => subscription.data.subscription.unsubscribe(); } catch { /* load exibe o erro de configuração. */ }
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    window.addEventListener("focus", refresh); window.addEventListener("gest-access-refresh",refresh);
    document.addEventListener("visibilitychange",refresh);
    const refreshTimer=window.setInterval(refresh,15000);
    return () => { requestId.current++; cleanup(); window.removeEventListener("gest-access-refresh",refresh); window.clearInterval(refreshTimer); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange",refresh); };
  }, []);
  const saveMember = async (next: BusinessMember) => {
    const original = members.find((row) => row.id === next.id);
    if (!canManageAccess(member) || !original || next.businessId !== member?.businessId || next.role === "owner" || original.role === "owner" || next.id === member.id) throw new Error("Sem permissão para alterar este usuário.");
    if (mode === "supabase") {
      const { error: saveError } = await getSupabase()!.rpc("set_member_permissions", { target_member: next.id, target_role: next.role, target_active: next.active, grants: validatePermissions(next.permissions) });
      if (saveError) throw new Error(saveError.message);
      await load(member.businessId, false);
    } else {
      const updated = members.map((row) => row.id === next.id ? next : row); setMembers(updated);
      setStorageScope("demo", "owner");
      try { appStorage.setItem("gest-demo-members", JSON.stringify(updated)); } finally { setStorageScope("demo", member.id); }
    }
  };
  const invite = async (name: string, email: string, role: AccessRole) => {
    if (!canManageAccess(member) || role === "owner") throw new Error("Sem permissão para cadastrar este perfil.");
    if (!name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Preencha nome e e-mail válido.");
    const previous = members.find(row => row.email.toLowerCase() === email.trim().toLowerCase());
    if (previous?.active) throw new Error("Este e-mail já tem acesso à clínica.");
    if (previous && mode === "demo") throw new Error("O reenvio de convites exige conexão com o Supabase.");
    if (mode === "supabase") {
      await checkCapacity(member!.businessId,"Usuários");
      const { data, error: inviteError } = await getSupabase()!.functions.invoke("invite-member", { body: { business_id: member!.businessId, name: name.trim(), email: email.trim().toLowerCase(), role } });
      if (inviteError || data?.error) {
        const response = inviteError?.context;
        const result = response instanceof Response ? await response.json().catch(() => null) : data;
        const messages:Record<string,string> = {
          email_limit: "O limite temporário de e-mails foi atingido. Aguarde antes de tentar novamente. O convite não foi enviado.",
          email_restricted: "O serviço de e-mail ainda não permite enviar convites a este endereço. Contate o suporte do DOCCLIN.",
          existing_account: "Já existe uma conta com este e-mail. Não foi enviado outro convite.",
          "Too many invitations. Try later.": "Muitas tentativas de convite. Aguarde 10 minutos e tente novamente.",
          "Permission denied": "Você não tem permissão para convidar usuários.",
          "Invalid invitation": "Confira o nome, o e-mail e o perfil do convite.",
          "Invitation sent but membership could not be created. Contact the administrator.": "O e-mail foi enviado, mas o convite não foi registrado. Contate o suporte do DOCCLIN."
        };
        throw new Error(messages[result?.error] ?? "Não foi possível enviar o convite. Confira os dados e tente novamente mais tarde.");
      }
      await load(member!.businessId, false);
    } else {
      const updated = [...members, { id: crypto.randomUUID(), businessId: "demo", name: name.trim(), email: email.trim().toLowerCase(), role, active: true, permissions: defaultPermissions(role) }];
      setMembers(updated);
      setStorageScope("demo", "owner");
      try { appStorage.setItem("gest-demo-members", JSON.stringify(updated)); } finally { setStorageScope("demo", member!.id); }
    }
  };
  const preview = (id: string) => { if (mode !== "demo") return; const next = members.find((row) => row.id === id && row.active); if (next) { setStorageScope("demo", next.id); setMember(next); } };
  const signOut = async () => { try { await flushStorage(); } catch { /* Always clear identity on logout. */ } requestId.current++; try { if (mode === "supabase") await getSupabase()!.auth.signOut({ scope: "local" }); } finally { connectStorage(null); storageIdentity.current = undefined; clearLocalAuthSession(); setMember(null); setStorageScope("signed-out", "none"); window.location.assign("/entrar"); } };
  return <AccessContext.Provider value={{ mode, loading, error, member, members, businesses, allowed: (view) => canAccess(member, view), manage: canManageAccess(member), saveMember, invite, preview, switchBusiness: load, signOut }}>{children}</AccessContext.Provider>;
}

export function AccessSettings() {
  const access = useAccess();
  const [selected, setSelected] = useState("");
  const activeMembers = access.members.filter(row => row.active);
  const person = activeMembers.find(row => row.id === selected) ?? activeMembers.find(row => row.id === access.member?.id) ?? activeMembers[0];
  const dialog = useRef<HTMLDialogElement>(null);
  const [removing, setRemoving] = useState<string>();
  useEffect(() => {
    if (removing && removing === person?.id) dialog.current?.showModal();
    else dialog.current?.close();
  }, [removing,person?.id]);
  const [draft, setDraft] = useState<BusinessMember | null>(null);
  const [notice, setNotice] = useState(""); const [busy, setBusy] = useState(false);
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [role, setRole] = useState<AccessRole>("reception");
  useEffect(() => { setDraft(person ? { ...person, permissions: { ...person.permissions } } : null); }, [person?.id,person?.role,person?.active,JSON.stringify(person?.permissions)]);
  const act = async (action: () => Promise<void>, message: string) => { setBusy(true); setNotice(""); try { await action(); setNotice(message); } catch (cause) { setNotice(cause instanceof Error ? cause.message : "Não foi possível salvar."); } finally { setBusy(false); } };
  if (!access.manage || !person || !draft) return <section className="client-record-panel"><header><h2>Meu acesso</h2></header><p>Seu administrador define quais áreas você pode utilizar.</p></section>;
  return <section className="v2-card settings-section-card access-settings">
    <header className="settings-section-head"><div><small>PERMISSÕES DA EQUIPE</small><h2><ShieldCheck size={18} />Usuários e acessos</h2></div><Users size={21}/></header>
    <p>Abra um grupo para escolher as permissões. Todos têm Início, Assistente, Limites, Primeiros passos e Configurações. Dentistas e recepcionistas podem ajustar apenas Aparência e Conta em Configurações.</p>
    <div className="access-settings-controls">
      <div className="access-control-select"><ClientSelect label="Usuário" value={`${person.name} · ${person.email}`} onChange={(value) => setSelected(activeMembers.find((row) => `${row.name} · ${row.email}` === value)?.id ?? person.id)} options={activeMembers.map((row) => `${row.name} · ${row.email}`)} /></div>
      <div className="access-control-select">{draft.role === "owner" ? <label>Perfil<strong>{roleLabels.owner}</strong></label> : <ClientSelect label="Perfil" value={roleLabels[draft.role]} onChange={(value) => { const nextRole = (Object.entries(roleLabels).find(([, label]) => label === value)?.[0] ?? draft.role) as AccessRole; setDraft({ ...draft, role: nextRole, permissions: defaultPermissions(nextRole) }); }} options={Object.entries(roleLabels).filter(([id]) => id !== "owner").map(([, label]) => label)} />}</div>
      <label className="access-check"><input type="checkbox" checked={draft.active} disabled={busy || person.role === "owner" || person.id === access.member?.id} onChange={() => setRemoving(person.id)} />Acesso ativo</label>
    </div>
    <div className="access-groups" key={draft.id}>
      {Array.from(new Set(appModules.map(([, , group])=>group))).map(group=>{
        const modules=appModules.filter(([, , section])=>section===group);
        const locked=busy || canManageAccess(draft) || person.id===access.member?.id;
        const granted=modules.filter(([,view])=>canAccess(draft,view)).length;
        return <details key={group}>
          <summary>{group}<small>{granted} de {modules.length}</small><ChevronDown size={16}/></summary>
          <div className="access-module-grid">{modules.map(([id,view])=>{
            const fixed=commonModules.has(id);
            const visible=canAccess(draft,view);
            const name=({clients:"Pacientes",clinical:"Consultas e prontuário",support:"Mensagens",team:"Colaboradores"} as Record<string,string>)[id]??view;
            return <div key={id} className="access-submodule">
              <label><input type="checkbox" checked={visible} disabled={locked||fixed}
                onChange={event=>setDraft({...draft,permissions:{...draft.permissions,[id]:event.target.checked}})}/>
                <span>{name}<small>{fixed?"Todos os perfis":"Visualizar"}</small></span></label>
              {visible && actionsFor(id).map(action=><label key={action}>
                <input type="checkbox" aria-label={actions[action]+" · "+name} checked={canWrite(draft,id,action)} disabled={locked}
                  onChange={event=>setDraft({...draft,permissions:{...draft.permissions,[id+":"+action]:event.target.checked}})}/>
                {id==="time_clock"?"Registrar ponto":id==="support"&&action==="create"?"Cadastrar e responder":actions[action]}</label>)}
            </div>;
          })}</div>
        </details>;
      })}
    </div>
    <footer className="client-record-footer access-settings-actions"><button className="lab-create-activity" disabled={busy || person.role === "owner" || person.id === access.member?.id} onClick={() => void act(() => access.saveMember(draft), "Permissões salvas.")}>Salvar acessos</button>{person.active && person.role !== "owner" && person.id !== access.member?.id ? <button type="button" className="lab-create-activity" disabled={busy} onClick={() => setRemoving(person.id)}>Remover acesso</button> : null}{access.mode === "demo" && person.active ? <button className="lab-create-activity is-secondary" onClick={() => access.preview(person.id)}>Visualizar como {person.name}</button> : null}</footer>
    <dialog ref={dialog} className="client-documents-dialog" aria-labelledby="remove-access-title" aria-describedby="remove-access-text" onClose={() => setRemoving(undefined)}>
      <header><h2 id="remove-access-title"><ShieldCheck size={18}/>Remover acesso?</h2></header>
      <p id="remove-access-text"><strong>{person.name}</strong> ({person.email}) perderá o acesso a esta clínica. O histórico será preservado.</p>
      <footer className="client-record-footer access-settings-actions">
        <button type="button" className="lab-create-activity is-secondary" onClick={()=>dialog.current?.close()}>Cancelar</button>
        <button type="button" className="lab-create-activity" disabled={busy || removing!==person.id} onClick={()=>{
          dialog.current?.close();
          void act(async()=>{await access.saveMember({...person,active:false});setSelected("");}, "Acesso removido.");
        }}>Remover acesso</button>
      </footer>
    </dialog>
    {notice ? <p role="status">{notice}</p> : null}
    <section className="access-invite"><h3><Users size={18} />Adicionar usuário</h3><form onSubmit={(event) => { event.preventDefault(); void act(() => access.invite(name, email, role), access.mode === "demo" ? "Usuário cadastrado na demonstração." : "Link enviado. O acesso à clínica só será ativado quando a pessoa aceitar o convite."); }}><label>Nome<input required value={name} onChange={(event) => setName(event.target.value)} /></label><label>E-mail<input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label><div className="access-control-select"><ClientSelect label="Perfil" value={roleLabels[role]} onChange={(value) => setRole((Object.entries(roleLabels).find(([, label]) => label === value)?.[0] ?? role) as AccessRole)} options={["admin", "reception", "employee"].map((id) => roleLabels[id as AccessRole])} /></div><button disabled={busy} className="lab-create-activity"><Plus size={15} />{access.mode === "demo" ? "Cadastrar usuário" : "Enviar convite"}</button></form></section>
    {access.businesses.length > 1 ? <label>Empreendimento<select value={access.member?.businessId} onChange={(event) => void access.switchBusiness(event.target.value)}>{access.businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}</select></label> : null}
  </section>;
}
