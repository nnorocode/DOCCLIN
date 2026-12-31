"use client";
import ErasePatient from "./ErasePatient";
import { canAccess, canWrite } from "../../lib/access-control";
import { nextAppointment, patientReceived } from "../../lib/patient-summary";
import { useAccess } from "./AccessControl";
import { checkCapacity } from "../../lib/supabase/capacity";
import { usePersistentState } from '../../lib/use-persistent-state';
import { validateAttachment } from '../../lib/file-security';
import { appStorage, isRemoteStorage, flushStorage } from "../../lib/local-store";
import { useInactivity } from "./InactivityFilter";
import { ClientSelect } from "./ClientSelect";
import EmptyTableBody from "./EmptyTableBody";
import { validateImage } from "../../lib/file-security";
import { indicatorValue, money, financeRows, readData, useDataRevision } from "../../lib/operational-data";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import InfoHint from "./InfoHint";
import ClinicalAlert from "./ClinicalAlert"; import ClientDocumentStatus from "./ClientDocumentStatus";
import { InformativeMetricCardPreview } from "../laboratorio/page";
import {
  CircleDollarSign,
  Check,
  ChevronDown,
  Edit3,
  Grid2X2,
  GripVertical,
  List,
  ListFilter,
  Medal,
  Plus,
  Search,
  UserCheck,
  UserRound,
  Users,
  X,
} from "lucide-react";

export type Client = {
  id: string;
  initials: string;
  name: string;
  email: string;
  type: string;
  contact: string;
  relative: string;
  total: string;
  status: string;
  source: string;
  birthday?: string;
  /** Responsável legal de paciente menor de 18 anos e a confirmação de que ele autorizou o cadastro. */
  guardian?: string;
  guardianConsent?: boolean;
  photo?: string;
  createdAt?: string;
  taxId?: string;
  phone?: string;
  whatsappReminderOptIn?: boolean;
  whatsappAutomationOptIn?: boolean;
  whatsappCampaignOptIn?: boolean;
  address?: string;
  city?: string;
  cityState?: string;
};

export function StandardModuleTop({ title, help, action, beforeCards, children }: { title: string; help: string; action?: ReactNode; beforeCards?: ReactNode; children: ReactNode }) {
  return (
    <>
      <div className={`v2-intro client-compact-intro${action ? " has-action" : ""}`}>
        <h1>
          {title}
          <InfoHint text={help} />
        </h1>
        {action ? <div className="module-title-action">{action}</div> : null}
      </div>
      {beforeCards}
      <section className="v2-metrics client-metrics client-overview-metrics">
        {children}
      </section>
    </>
  );
}

const initial: Client[] = [
  {
    id: "1248",
    initials: "AC",
    name: "Ana Carolina Souza",
    email: "ana.souza@email.com.br",
    type: "Pessoa Física",
    contact: "23/05/2025",
    relative: "Há 2 dias",
    total: "R$ 18.750,00",
    status: "Ativo",
    source: "Indicação",
    birthday: "1991-05-12",
  },
  {
    id: "1247",
    initials: "MP",
    name: "Marcos Pereira",
    email: "marcos.pereira@email.com.br",
    type: "Pessoa Física",
    contact: "21/05/2025",
    relative: "Há 4 dias",
    total: "R$ 7.250,00",
    status: "Ativo",
    source: "Instagram",
    birthday: "1988-11-03",
  },
  {
    id: "1246",
    initials: "LF",
    name: "Lojas Fênix Ltda.",
    email: "contato@lojasfenix.com.br",
    type: "Pessoa Jurídica",
    contact: "16/05/2025",
    relative: "Há 9 dias",
    total: "R$ 56.430,00",
    status: "Ativo",
    source: "Google",
    birthday: "1982-02-19",
  },
  {
    id: "1245",
    initials: "JB",
    name: "Juliana Batista",
    email: "juliana.batista@email.com.br",
    type: "Pessoa Física",
    contact: "14/05/2025",
    relative: "Há 11 dias",
    total: "R$ 3.980,00",
    status: "Inativo",
    source: "WhatsApp",
    birthday: "1995-07-26",
  },
  {
    id: "1244",
    initials: "TC",
    name: "TechConnect Soluções Ltda.",
    email: "comercial@techconnect.com.br",
    type: "Pessoa Jurídica",
    contact: "12/05/2025",
    relative: "Há 13 dias",
    total: "R$ 89.300,00",
    status: "Ativo",
    source: "Indicação",
    birthday: "1986-12-08",
  },
  {
    id: "1243",
    initials: "RP",
    name: "Roberto Pinheiro",
    email: "roberto.pinheiro@email.com.br",
    type: "Pessoa Física",
    contact: "08/05/2025",
    relative: "Há 17 dias",
    total: "R$ 2.150,00",
    status: "Inativo",
    source: "Instagram",
    birthday: "1979-04-14",
  },
];

const currencyToNumber = (value: string) =>
  Number(value.replace(/[^\d,]/g, "").replace(",", "."));

function clientRanking(rows: Client[], clientId: string) {
  const position =
    [...rows]
      .sort((a, b) => currencyToNumber(b.total) - currencyToNumber(a.total))
      .findIndex((client) => client.id === clientId) + 1;

  const tier =
    position === 1
      ? "diamond"
      : position <= 3
        ? "gold"
        : position <= 5
          ? "silver"
          : "bronze";

  return {
    position,
    tier,
    label:
      tier === "diamond"
        ? "Diamante"
        : tier === "gold"
          ? "Ouro"
          : tier === "silver"
            ? "Prata"
            : "Bronze",
  };
}

export default function ClientsExperience({
  onDetails, onAnamnesis,
}: {
  onDetails: (record: string[]) => void;
  onAnamnesis?: (id:string,name:string)=>void;
}) {
  const member=useAccess().member;
  const business = member?.businessId;
  const canCreate=canWrite(member,"clients","create");
  const [rows, setRows] = usePersistentState<Client[]>('gest-clients', initial, []);
  const revision=useDataRevision();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("Mais recentes");
  const [statusFilter, setStatusFilter] = useState("Todos");
  const [typeFilter, setTypeFilter] = useState("Todos");
  const [panel, setPanel] = useState<Client | null | "new">(null);
  const [pageSize, setPageSize] = useState(5);
  const [currentPage, setCurrentPage] = useState(1);
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");

  const openNewClient = async () => {
    if(!canCreate)return;
    try {
      if(isRemoteStorage()) await checkCapacity(business ?? "", "Clientes");
      setPanel("new");
    } catch(error) {
      if(error instanceof Error) window.dispatchEvent(new CustomEvent("gest-app-toast",{detail:error.message}));
    }
  };
  useEffect(() => {
    window.addEventListener("gest:create-client", openNewClient);
    return () => window.removeEventListener("gest:create-client", openNewClient);
  }, [business,canCreate]);

  const seesFinance=canAccess(member,"Financeiro");
  const withTotals = useMemo(() => {
    const received = patientReceived(rows, seesFinance ? financeRows() : []);
    return rows.map(client => ({ ...client, total: seesFinance ? money((received.get(client.id) ?? 0) / 100) : "—" }));
  }, [rows, revision, seesFinance]);
  const returns = useMemo(() => {
    const events = readData<Parameters<typeof nextAppointment>[2]>("gest-agenda-events", []);
    return new Map(rows.map(client => {
      const next = nextAppointment(rows, client, events);
      return [client.id, next ? `${next.date.split("-").reverse().join("/")}, ${String(Math.floor(next.startMinutes / 60)).padStart(2, "0")}:${String(next.startMinutes % 60).padStart(2, "0")}` : "A definir"];
    }));
  }, [rows, revision]);
  const inactivity=useInactivity();
  useEffect(()=>setCurrentPage(1),[inactivity.filterKey]);
  const filtered = useMemo(
    () =>
      withTotals
        .filter((client) =>
          `${client.name} ${client.email}`
            .toLowerCase()
            .includes(query.toLowerCase()),
        )
        .filter((client) => statusFilter === "Todos" || client.status === statusFilter)
        .filter((client) => typeFilter === "Todos" || client.type === typeFilter)
        .filter(client=>inactivity.matches(client.name,client.contact))
        .sort((a, b) =>
          sort === "A–Z"
            ? a.name.localeCompare(b.name)
            : sort === "Z–A"
              ? b.name.localeCompare(a.name)
              : sort === "Maior valor"
                ? currencyToNumber(b.total) - currencyToNumber(a.total)
                : sort === "Menor valor"
                  ? currencyToNumber(a.total) - currencyToNumber(b.total)
                  : 0,
        ),
    [withTotals, query, sort, statusFilter, typeFilter, revision, inactivity],
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageStart = (currentPage - 1) * pageSize;
  const visibleClients = filtered.slice(pageStart, pageStart + pageSize);

  useEffect(() => {
    setCurrentPage(1);
  }, [query, sort, statusFilter, typeFilter, pageSize]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  const save = async (client: Client) => {
    setRows((current) =>
      panel === "new"
        ? [client, ...current]
        : current.map((item) => (item.id === client.id ? client : item)),
    );
    try { await flushStorage(); } catch { return; }
    setPanel(null);
    window.dispatchEvent(new CustomEvent("gest-app-toast", { detail: panel === "new" ? "Cliente cadastrado com sucesso." : "Cliente atualizado com sucesso." }));
  };

  return (
    <>
      <StandardModuleTop title="Pacientes" help="Gerencie os cadastros e acompanhe o relacionamento com seus pacientes.">
        <Metric
          label="Total de pacientes"
          value={String(rows.length)}
          detail="Cadastrados"
          tone="blue"
        />
        <Metric
          label="Pacientes ativos"
          value={String(rows.filter(row=>row.status === "Ativo").length)}
          detail="Cadastrados"
          tone="teal"
        />
        <Metric
          label="Pacientes inativos"
          value={String(rows.filter(row=>row.status === "Inativo").length)}
          detail="Cadastrados"
          tone="rose"
        />
        <Metric
          label="Ticket médio"
          value={money(indicatorValue("Ticket médio"))}
          detail="Lançamentos do mês"
          tone="violet"
        />
      </StandardModuleTop>

      <article className="v2-card v2-client-table v2-ranked-client-table">
        <header>
          <div className="lab-search-form client-local-search">
            <Search size={19} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar pacientes por nome, e-mail ou telefone..."
            />
            <button type="button" className={query ? "visible" : ""} onClick={() => setQuery("")} aria-label="Limpar busca"><X size={16} /></button>
          </div>
          <ClientSelect label="Status" value={statusFilter} onChange={setStatusFilter} showDot options={["Todos", "Ativo", "Inativo"]} />
          <ClientSelect label="Tipo" value={typeFilter} onChange={setTypeFilter} options={["Todos", "Pessoa Física", "Pessoa Jurídica"]} />
          {inactivity.controls}
          <ClientSelect label="Ordenar por" value={sort} onChange={setSort} options={["Mais recentes", "Mais antigos", "A–Z", "Z–A", "Maior valor", "Menor valor"]} />
          <button className="lab-create-activity" disabled={!canCreate} onClick={openNewClient}>
            <Plus size={17} />
            Cadastrar paciente
          </button>
          <div className="client-view-toggle" role="group" aria-label="Visualização dos clientes">
            <button type="button" className={viewMode === "list" ? "active" : ""} aria-label="Visualizar em lista" aria-pressed={viewMode === "list"} onClick={() => setViewMode("list")}>
              <List size={18} />
            </button>
            <button type="button" className={viewMode === "grid" ? "active" : ""} aria-label="Visualizar em grade" aria-pressed={viewMode === "grid"} onClick={() => setViewMode("grid")}>
              <Grid2X2 size={17} />
            </button>
          </div>
        </header>

        {viewMode === "list" ? <div className="client-directory-scroll" role="region" aria-label="Lista de pacientes" tabIndex={0}><table className="client-directory-table">
          <thead>
            <tr>
              {[
                "Nº",
                "Ranking",
                "Paciente",
                "Tipo",
                "Último contato",
                "Total vendido",
                "Status", "Pendências doc.",
                "Ações",
              ].map((item) => (
                <th key={item} className={item==="Ações"?"client-actions-heading":item==="Cliente"?"client-name-heading":undefined}>{item}</th>
              ))}
            </tr>
          </thead>
          <EmptyTableBody>
            {visibleClients.map((client, index) => {
              const rank = clientRanking(withTotals, client.id);

              return (
                <tr key={client.id}>
                  <td>{pageStart + index + 1}</td>
                  <td>
                    <span className={`client-rank-badge ${rank.tier}`}>
                      <Medal size={13} strokeWidth={2} />
                      #{rank.position}
                    </span>
                  </td>
                  <td>
                    <i className="initials">{client.photo ? <img src={client.photo} alt={`Foto de ${client.name}`} /> : client.name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join("").toLocaleUpperCase("pt-BR")}</i>
                    <div>
                      <strong>{client.name} <ClinicalAlert patientId={client.id} patientName={client.name}/></strong>
                      <small>{client.email}</small>
                    </div>
                  </td>
                  <td>
                    <span
                      className={
                        client.type === "Pessoa Jurídica" ? "type legal" : "type"
                      }
                    >
                      {client.type}
                    </span>
                  </td>
                  <td>
                    <strong>{client.contact}</strong>
                    <small>{client.relative}</small>
                  </td>
                  <td>{client.total}</td>
                  <td>
                    <span
                      className={
                        client.status === "Ativo"
                          ? "status active"
                          : "status inactive"
                      }
                    >
                      ●　{client.status}
                    </span>
                  </td>
                  <td><ClientDocumentStatus patientId={client.id} patientName={client.name}/></td><td className="client-actions-cell">

                    <button
                      type="button"
                      className="lab-create-activity client-details-action patient-ficha-action"
                      onClick={() =>
                        onDetails([
                          String(pageStart + index + 1),
                          client.name,
                          client.type,
                          client.contact,
                          client.total,
                          client.status,
                          client.birthday ? new Date(`${client.birthday}T12:00:00`).toLocaleDateString("pt-BR") : "",
                          client.id,
                        ])
                      }
                    >
                      Ficha
                    </button>
                    <button
                      className="v2-icon-button"
                      title="Reordenar cliente" aria-label="Reordenar cliente"
                    >
                      <ListFilter size={18} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </EmptyTableBody>
        </table></div> : (
          <section className="client-card-grid" aria-label="Clientes em grade">
            {visibleClients.map((client, index) => (
              <ClientGridCard
                key={client.id}
                client={client}
                nextReturn={returns.get(client.id) ?? "A definir"}
                rank={clientRanking(withTotals, client.id)}
                tone={(["peach", "gray", "blue"] as const)[index % 3]}
                onDetails={() => onDetails([
                  String(pageStart + index + 1),
                  client.name,
                  client.type,
                  client.contact,
                  client.total,
                  client.status,
                  client.birthday ? new Date(`${client.birthday}T12:00:00`).toLocaleDateString("pt-BR") : "",
                  client.id,
                ])}
                onAnamnesis={onAnamnesis?()=>onAnamnesis(client.id,client.name):undefined}
                onEdit={() => canWrite(member,"clients","edit") && setPanel(client)}
              />
            ))}
          </section>
        )}

        <footer>
          <ClientSelect compact label="Mostrar por página" value={String(pageSize)} onChange={(value) => setPageSize(Number(value))} options={["5", "10", "25", "50", "100"]} />
          <span>Mostrando {filtered.length ? pageStart + 1 : 0} a {Math.min(filtered.length, pageStart + pageSize)} de {filtered.length} clientes</span>
          <div className="pagination">
            <button type="button" aria-label="Página anterior" disabled={currentPage === 1} onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}>‹</button>
            {Array.from({ length: totalPages }, (_, index) => index + 1).map((page) => (
              <button
                type="button"
                key={page}
                className={page === currentPage ? "active" : ""}
                aria-current={page === currentPage ? "page" : undefined}
                onClick={() => setCurrentPage(page)}
              >
                {page}
              </button>
            ))}
            <button type="button" aria-label="Próxima página" disabled={currentPage === totalPages} onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}>›</button>
          </div>
        </footer>
      </article>

      {panel && (
        <ClientForm
          client={panel === "new" ? undefined : panel}
          onClose={() => setPanel(null)}
          onSave={save}
        />
      )}
    </>
  );
}

function Metric({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: string;
  detail: string;
  tone: "blue" | "rose" | "amber" | "violet" | "teal" | "gray";
}) {
  const Icon = label.includes("inativos")
    ? UserRound
    : label.includes("ativos")
      ? UserCheck
      : label.includes("Ticket")
        ? CircleDollarSign
        : Users;

  return <InformativeMetricCardPreview tone={tone} icon={Icon} title={label} value={value} change={detail} />;
}

export { ClientSelect } from "./ClientSelect";

function ClientGridCard({ client, nextReturn, rank, tone, onDetails, onEdit, onAnamnesis }: {
  client: Client;
  nextReturn: string;
  rank: ReturnType<typeof clientRanking>;
  tone: "peach" | "gray" | "blue";
  onDetails: () => void;
  onAnamnesis?:()=>void;
  onEdit: () => void;
}) {
  return (
    <article className={`client-grid-card is-${tone}`}>
      <div className="client-grid-profile">
        <div className="client-grid-avatar">
          {client.photo ? <img src={client.photo} alt={`Foto de ${client.name}`} /> : client.name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join("").toLocaleUpperCase("pt-BR")}
          <i className={client.status === "Ativo" ? "active" : ""} aria-hidden />
        </div>
        <h2>{client.name} <ClinicalAlert patientId={client.id} patientName={client.name}/></h2>
        <p>{client.email}</p>
      </div>
      <div className="client-grid-facts">
        <div><small>Tipo</small><strong>{client.type === "Pessoa Jurídica" ? "PJ" : "PF"}</strong></div>
        <div><small>Último contato</small><strong>{client.contact}</strong></div>
        <div><small>Total vendido</small><strong>{client.total}</strong></div>
        <div><small>Status</small><strong className="client-grid-status"><i /> {client.status}</strong></div>
        <div><small>Ranking</small><strong>{rank.label} · {rank.position}º</strong></div>
        <div><small>Retorno</small><strong>{nextReturn}</strong></div>
      </div>
      <footer>

        <button type="button" className="lab-create-activity client-details-action patient-ficha-action" onClick={onDetails}>Ficha</button>
        <button type="button" title="Organizar posição" aria-label="Organizar posição"><GripVertical size={18} /></button>
      </footer>
    </article>
  );
}

function minor(birthday: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthday)) return false;
  const [year, month, day] = birthday.split("-").map(Number);
  return new Date(year + 18, month - 1, day) > new Date();
}

export function ClientForm({
  client,
  onClose,
  onErased = onClose,
  onSave,
}: {
  client?: Client;
  onClose: () => void;
  onErased?: () => void;
  onSave: (client: Client) => void;
}) {
  const access = useAccess();
  const [guardian, setGuardian] = useState(client?.guardian ?? "");
  const [guardianConsent, setGuardianConsent] = useState(client?.guardianConsent === true);
  const [name, setName] = useState(client?.name ?? "");
  const [photo, setPhoto] = useState(client?.photo ?? "");
  const [email, setEmail] = useState(client?.email ?? "");
  const [type, setType] = useState(client?.type ?? "Pessoa Física");
  const [source, setSource] = useState(client?.source ?? "Indicação");
  const [status, setStatus] = useState(client?.status ?? "Ativo");
  const [birthday, setBirthday] = useState(client?.birthday ?? "");
  const [taxId,setTaxId]=useState(client?.taxId??"");
  const [phone,setPhone]=useState(client?.phone??"");
  const [whatsappReminderOptIn,setWhatsappReminderOptIn]=useState(client?.whatsappReminderOptIn===true);
  const [whatsappCampaignOptIn,setWhatsappCampaignOptIn]=useState(client?.whatsappCampaignOptIn===true);
  const [whatsappAutomationOptIn,setWhatsappAutomationOptIn]=useState(client?.whatsappAutomationOptIn===true);
  const [address,setAddress]=useState(client?.address??"");
  const [city,setCity]=useState(client?.city??client?.cityState??"");
  const [photoError,setPhotoError]=useState("");
  const underage = type === "Pessoa Física" && minor(birthday);

  return (
    <aside className="v2-record-drawer client-form-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <form
        className="v2-dialog v2-client-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim() || !taxId.trim()) return;
          const initials = name
            .split(" ")
            .map((part) => part[0])
            .join("")
            .slice(0, 2)
            .toUpperCase();

          onSave({
            ...client,
            id: client?.id ?? crypto.randomUUID(),
            initials,
            name,
            email,
            createdAt: client?.createdAt ?? new Date().toISOString(),
            type,
            contact: client?.contact ?? "",
            relative: client?.relative ?? "Sem contato registrado",
            total: client?.total ?? "R$ 0,00",
            status,
            source,
            birthday,
            guardian: underage ? guardian.trim() : undefined,
            guardianConsent: underage ? guardianConsent : undefined,
            photo,
            taxId,phone,address,city,cityState:city,whatsappReminderOptIn: Boolean(phone.trim() && whatsappReminderOptIn),
            whatsappCampaignOptIn: Boolean(phone.trim() && whatsappCampaignOptIn),
            whatsappAutomationOptIn: Boolean(phone.trim() && whatsappAutomationOptIn),
          });
        }}
      >
        <button type="button" className="close" onClick={onClose}>
          <X />
        </button>
        <small>PACIENTES</small>
        <h2>{client ? "Editar paciente" : "Cadastrar paciente"}</h2>
        <p className="client-form-description">Preencha as informações principais para manter o relacionamento organizado.</p>
        <label className="client-photo-upload">
          <i className="initials">{photo ? <img src={photo} alt="Prévia da foto" /> : (name || "CL").split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase()}</i>
          <span>Foto do paciente<small>Opcional. O nome continua visível quando não houver foto.</small></span>
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={async (event) => { const file = event.target.files?.[0]; if(!file)return;try {await validateImage(file);}catch(error){setPhotoError(error instanceof Error?error.message:"Imagem inválida.");return;}const reader=new FileReader();reader.onload=()=>{setPhoto(String(reader.result));setPhotoError("");};reader.readAsDataURL(file); }} />
        </label>
        {photoError&&<p role="alert" className="clinical-error">{photoError}</p>}
        <div>
          <label>
            Nome ou razão social *
            <input
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Nome completo"
            />
          </label>
          <label>
            CPF/CNPJ *
            <input required value={taxId} onChange={event=>setTaxId(event.target.value)} placeholder="CPF ou CNPJ" />
          </label>
          <ClientSelect compact label="Tipo" value={type} onChange={setType} options={["Pessoa Física", "Pessoa Jurídica"]} />
          <label>
            Telefone / WhatsApp
            <input value={phone} onChange={event=>{setPhone(event.target.value);setWhatsappReminderOptIn(false);setWhatsappAutomationOptIn(false);setWhatsappCampaignOptIn(false);}} placeholder="(00) 00000-0000" />
          </label>
          <label><input type="checkbox" checked={whatsappReminderOptIn} disabled={!phone.trim()} onChange={event=>setWhatsappReminderOptIn(event.target.checked)} />Paciente autorizou lembretes de consulta por WhatsApp</label>
          <label><input type="checkbox" checked={whatsappAutomationOptIn} disabled={!phone.trim()} onChange={event=>setWhatsappAutomationOptIn(event.target.checked)} />Paciente autorizou outras mensagens automáticas por WhatsApp, incluindo lembretes de cobrança e aniversário</label>
          <label><input type="checkbox" checked={whatsappCampaignOptIn} disabled={!phone.trim()} onChange={event=>setWhatsappCampaignOptIn(event.target.checked)} />Paciente autorizou campanhas de datas comemorativas pelo WhatsApp</label>
          <label>
            E-mail
            <input value={email} onChange={(event) => setEmail(event.target.value)} placeholder="cliente@email.com" />
          </label>
          <label>
            Data de nascimento
            <input type="date" value={birthday} onChange={(event) => setBirthday(event.target.value)} />
          </label>
          {underage && <>
            <label>
              Responsável legal *
              <input required pattern={String.raw`.*\S.*`} maxLength={160} value={guardian} onChange={event => { setGuardian(event.target.value); setGuardianConsent(false); }} placeholder="Nome completo do responsável" />
            </label>
            <label><input type="checkbox" required checked={guardianConsent} onChange={event => setGuardianConsent(event.target.checked)} />O responsável autorizou o cadastro e o uso dos dados do paciente, que é menor de 18 anos</label>
          </>}
          <ClientSelect compact label="Origem do paciente" value={source} onChange={setSource} options={["Indicação", "Instagram", "Facebook", "Google", "WhatsApp", "Outro"]} />
          <label>
            Endereço
            <input value={address} onChange={event=>setAddress(event.target.value)} placeholder="Rua, número, complemento" />
          </label>
          <label>
            Cidade / UF
            <input value={city} onChange={event=>setCity(event.target.value)} placeholder="Cidade, UF" />
          </label>
          <ClientSelect compact label="Status" value={status} onChange={setStatus} showDot options={["Ativo", "Inativo"]} />
        </div>
        {client && access.mode === "supabase" && access.manage && <ErasePatient business={access.member!.businessId} patient={client.id} name={client.name} onErased={onErased} />}
        <footer>
          <button type="button" onClick={onClose}>
            Cancelar
          </button>
          <button className="v2-primary" type="submit">
            Salvar paciente
          </button>
        </footer>
      </form>
    </aside>
  );
}
