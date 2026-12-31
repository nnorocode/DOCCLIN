"use client";

import { ArrowLeft, ArrowRight, CalendarClock, Check, ChevronDown, ClipboardList, Eye, EyeOff, Mail, RotateCcw, UserPlus, Users, Wallet } from "lucide-react";
import {roleLabels, type AccessRole} from "../../../lib/access-control";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ClientSelect } from "../../inicio/ClientSelect";
import AccountProviders from "./AccountProviders";
import { useCaptcha } from "../../components/Captcha";
import { legalVersion } from "../../../lib/company";
import { authEmailRedirect, clearLocalAuthSession, getSupabase, setSessionPersistence, signInWithProvider, supabaseConfigured, type AccountProvider } from "../../../lib/supabase/client";
import type { User } from "@supabase/supabase-js";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

const loginPath = "/entrar";
const signupPath = "/cadastro";
const recoveryPath = "/recuperar-senha";

function useAuthRequest() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const pending = useRef(false);
  async function run(action: () => Promise<void>, fallback: string) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setMessage("");
    try { await action(); }
    catch { setMessage(fallback); }
    finally { pending.current = false; setBusy(false); }
  }
  return { busy, message, setMessage, run };
}

function TermsField() {
  return <label className="access-lab-remember access-lab-terms"><input type="checkbox" name="terms" required /><span>Li e aceito os <a href="/termos" target="_blank">termos de uso</a> e a <a href="/privacidade" target="_blank">política de privacidade</a></span></label>;
}

function FieldMessage({ message }: { message: string }) {
  return message ? <p className="access-lab-error" role="alert">{message}</p> : null;
}

const valuesOf = (form: HTMLFormElement) => new FormData(form);
const valueOf = (values: FormData, key: string) => String(values.get(key) ?? "").trim();

const priorities = [
  { id: "Reduzir faltas e organizar a agenda", label: "Agenda e faltas", icon: CalendarClock },
  { id: "Manter prontuários em dia", label: "Prontuários", icon: ClipboardList },
  { id: "Controlar custos e definir preços", label: "Custos e preços", icon: Wallet },
  { id: "Atrair e manter pacientes", label: "Atrair pacientes", icon: UserPlus },
  { id: "Acompanhar retornos de pacientes", label: "Retornos", icon: RotateCcw },
  { id: "Organizar a rotina da equipe", label: "Rotina da equipe", icon: Users },
];

type Screen = "entrar" | "cadastro" | "recuperar-senha";

const symbols = '!@#$%^&*()_+-=[]{};\':"|<>?,./`~';
const passwordRules = [
  { label: "8 caracteres", matches: (value: string) => Array.from(value).length >= 8 },
  { label: "Uma letra maiúscula", matches: (value: string) => /[A-Z]/.test(value) },
  { label: "Uma letra minúscula", matches: (value: string) => /[a-z]/.test(value) },
  { label: "Um número", matches: (value: string) => /[0-9]/.test(value) },
  { label: "Um símbolo", matches: (value: string) => Array.from(value).some(character => symbols.includes(character)) },
];
const passwordLevels = ["Fraca", "Média", "Forte"];

function PasswordRequirements({ value, id }: { value: string; id: string }) {
  const rules = passwordRules;
  const checks = rules.map(({ label, matches }) => ({ label, met: matches(value) }));
  const metCount = checks.filter(({ met }) => met).length;
  const strong = metCount === rules.length && value.length >= 12 && /\p{L}/u.test(value);
  const level = strong ? 3 : metCount >= 2 ? 2 : 1;

  return (
    <div className="access-lab-password-guide" id={id}>
      <span className="access-lab-password-level">Força da senha <strong aria-live="polite">{passwordLevels[level - 1]}</strong></span>
      <div className="access-lab-strength" data-level={level} aria-hidden>
        <span /><span /><span />
      </div>
      <ul aria-label="Requisitos da senha">
        {checks.map(({ label, met }) => (
          <li key={label} data-met={met}>
            <Check size={13} aria-hidden className={met ? undefined : "access-lab-unmet"} />
            {label}<span className="access-lab-sr"> {met ? "atendido" : "pendente"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PasswordField({ label = "Senha", isNew = false, id }: { label?: string; isNew?: boolean; id?: string }) {
  const [visible, setVisible] = useState(false);
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const rules = passwordRules;
  const showRequirements = isNew && Boolean(value || invalid);
  const descriptionId = [
    showRequirements ? `${inputId}-requisitos` : "",
    invalid ? `${inputId}-erro` : "",
  ].filter(Boolean).join(" ");

  return (
    <div className="access-lab-field">
      <label htmlFor={inputId}>{label}</label>
      <div className="access-lab-password">
        <input
          id={inputId}
          name={inputId}
          type={visible ? "text" : "password"}
          autoComplete={isNew ? "new-password" : "current-password"}
          minLength={isNew ? 8 : undefined}
          aria-describedby={descriptionId || undefined}
          aria-invalid={invalid || undefined}
          onInvalid={isNew ? (event) => {
            event.preventDefault();
            setInvalid(true);
            event.currentTarget.focus();
          } : undefined}
          onChange={isNew ? ({ currentTarget }) => {
            const nextValue = currentTarget.value;
            setValue(nextValue);
            setInvalid(false);
            currentTarget.setCustomValidity(nextValue && !rules.every(({ matches }) => matches(nextValue))
              ? "Use 8 caracteres, com maiúscula, minúscula, número e símbolo."
              : "");
          } : undefined}
          maxLength={128}
          placeholder={isNew ? "Pelo menos 8 caracteres" : "Informe sua senha"}
          required
        />
        <button type="button" aria-label={visible ? "Ocultar senha" : "Mostrar senha"} onClick={() => setVisible(!visible)}>
          {visible ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
      {invalid && <p className="access-lab-error" id={`${inputId}-erro`} role="alert">{value ? "Complete os requisitos da senha." : "Informe sua senha."}</p>}
      {showRequirements && <PasswordRequirements value={value} id={`${inputId}-requisitos`} />}
    </div>
  );
}

function EmailField({ focusOnMount = false }: { focusOnMount?: boolean }) {
  const email = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusOnMount) email.current?.focus({ preventScroll: true });
  }, [focusOnMount]);

  return (
    <label className="access-lab-field">
      <span>E-mail</span>
      <input ref={email} name="email" type="email" autoComplete="email" placeholder="nome@exemplo.com" maxLength={254} required />
    </label>
  );
}

function Result({ title, children, mail = false }: { title: string; children: React.ReactNode; mail?: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);

  return (
    <div className="access-lab-result">
      <h1 ref={heading} tabIndex={-1}>{title}</h1>
      <span className="access-lab-result-icon">{mail ? <Mail size={25} aria-hidden /> : <Check size={25} aria-hidden />}</span>
      {children}
    </div>
  );
}

/** Código do convite Pro, presente no link recebido por e-mail. */
function pilotInvitation(value: unknown = new URLSearchParams(window.location.search).get("convite")) {
  return typeof value === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value : undefined;
}

/** Acesso iniciado por Google, Microsoft ou Apple. Vale só nesta aba, até a pessoa voltar do provedor. */
const providerAccess = {
  key: "docclin-provider-access",
  read(): { provider: AccountProvider; invitation?: string } | null {
    try { return JSON.parse(window.sessionStorage.getItem(this.key) ?? "null"); } catch { return null; }
  },
  start(provider: AccountProvider) { window.sessionStorage.setItem(this.key, JSON.stringify({ provider, invitation: pilotInvitation() })); },
  clear() { try { window.sessionStorage.removeItem(this.key); } catch { /* Armazenamento indisponível. */ } },
};

function useProviderAccess({ run, setMessage }: ReturnType<typeof useAuthRequest>) {
  return (provider: AccountProvider) => void run(async () => {
    providerAccess.start(provider);
    if (await signInWithProvider(provider)) return;
    providerAccess.clear();
    setMessage(`O acesso com ${provider} ainda está indisponível. Use e-mail e senha.`);
  }, `Não foi possível abrir o acesso com ${provider} agora. Tente novamente ou use e-mail e senha.`);
}

/** Depois do login: ativa o convite Pro ou cria a clínica do cadastro. "cadastro" indica que faltam os dados da clínica. */
async function openAccount(user: User, linked?: string): Promise<"inicio" | "cadastro" | "convite"> {
  const db = getSupabase()!;
  // Guarda a data do aceite no servidor. Se falhar, o próximo login tenta de novo.
  if (user.user_metadata.terms_version) await db.rpc("accept_terms", { version: user.user_metadata.terms_version }).then(() => undefined, () => undefined);
  const { data: members, error: memberError } = await db.from("business_members").select("id").eq("user_id", user.id).limit(1);
  if (memberError) throw memberError;
  const metadata = user.user_metadata;
  if (!members?.length && !metadata.business_name) return "cadastro";
  const invitation = linked ?? (members?.length ? undefined : pilotInvitation(metadata.pilot_invitation ?? null));
  const { error: pilotError } = invitation && metadata.business_name ? await db.rpc("accept_pilot", { invitation }) : { error: null };
  if (pilotError && linked) return "convite";
  if (!members?.length && (!invitation || pilotError)) {
    const { error: onboardingError } = await db.rpc("create_owned_business", { business_name: metadata.business_name, owner_name: metadata.full_name || "Responsável" });
    if (onboardingError) throw onboardingError;
  }
  return "inicio";
}
const refusedInvitation = "Este convite expirou, já foi usado ou foi enviado para outro e-mail. Entre pelo endereço normal ou peça um novo convite à equipe DOCCLIN.";

function Login({ notice }: { notice: string }) {
  const router = useRouter();
  const request = useAuthRequest();
  const { busy, setMessage, run } = request, message = request.message || notice;
  const form = useRef<HTMLFormElement>(null);
  const choose = useProviderAccess(request);
  const captcha = useCaptcha();
  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = valuesOf(event.currentTarget);
    await run(async () => {
      const db = getSupabase()!;
      setSessionPersistence(fields.has("remember"));
      const { data, error } = await db.auth.signInWithPassword({ email: valueOf(fields, "email"), password: String(fields.get("login-password") ?? ""), options: { captchaToken: await captcha.take() } });
      if (error || !data.user) {
        setMessage(error?.code === "email_not_confirmed" ? "Confirme seu e-mail antes de entrar."
          : error?.code === "invalid_credentials" ? "E-mail ou senha incorretos."
          : "Não foi possível entrar agora. Tente novamente.");
        return;
      }
      if (await openAccount(data.user, pilotInvitation()) === "convite") { setMessage(refusedInvitation); return; }
      router.replace("/inicio");
    }, "Não foi possível concluir o acesso agora. Tente novamente.");
  }

  return (
    <>
      <header className="access-lab-heading">
        <h1>Entre na sua conta</h1>
      </header>
      <form ref={form} className="access-lab-form" onSubmit={signIn}>
        <EmailField focusOnMount />
        <PasswordField id="login-password" />
        <label className="access-lab-remember"><input type="checkbox" name="remember" defaultChecked /> Manter conectado</label>
        <Link className="access-lab-forgot" href={recoveryPath}>Esqueci minha senha</Link>
        <FieldMessage message={message} />
        {captcha.widget}
        <button className="access-lab-primary" type="submit" disabled={busy}>Entrar <ArrowRight size={17} aria-hidden /></button>
      </form>
      <AccountProviders disabled={busy} onChoose={provider => { setSessionPersistence(new FormData(form.current!).has("remember")); choose(provider); }} />
      <p className="access-lab-footer">Primeiro acesso? <Link href={signupPath}>Criar conta</Link></p>
    </>
  );
}

function SelectField({ label, options }: { label: string; options: string[] }) {
  const [value, setValue] = useState("Selecione");
  return <><ClientSelect label={label} value={value} onChange={setValue} options={options} labelTrigger /><input type="hidden" name={label} value={value === "Selecione" ? "" : value} /></>;
}

function passwordsMatch(event: FormEvent<HTMLFormElement>, passwordId: string, confirmationId: string) {
  const fields = event.currentTarget.elements;
  const password = fields.namedItem(passwordId) as HTMLInputElement;
  const confirmation = fields.namedItem(confirmationId) as HTMLInputElement;
  if (password.value === confirmation.value) return true;

  confirmation.focus();
  return false;
}

function PasswordConfirmation({ id, error }: { id: string; error: boolean }) {
  return (
    <>
      <label className="access-lab-field">
        <span>Confirme a senha</span>
        <input id={id} name={id} type="password" autoComplete="new-password" maxLength={128} required aria-invalid={error} aria-describedby={error ? `${id}-erro` : undefined} />
      </label>
      {error && <p className="access-lab-error" id={`${id}-erro`} role="alert">As duas senhas precisam ser iguais.</p>}
    </>
  );
}

function Signup({ clinic, setClinic }: { clinic: boolean; setClinic: (value: boolean) => void }) {
  const [complete, setComplete] = useState(false);
  const [step, setStep] = useState<"profile" | "next" | "schedule">("profile");
  const profile = useRef<FormData | null>(null);
  const [error, setError] = useState(false);
  const identity = useRef<{ name: string; email: string; phone: string; password: string } | null>(null);
  const signupHeading = useRef<HTMLHeadingElement>(null);
  const router = useRouter();
  const request = useAuthRequest();
  const { busy, message, setMessage, run } = request;
  const choose = useProviderAccess(request);
  const captcha = useCaptcha();
  const [pilot, setPilot] = useState<string>();
  // Conta aberta pelo provedor: nome e e-mail já vieram de lá e não há senha para criar.
  const [providerUser, setProviderUser] = useState<User>();

  useEffect(() => { signupHeading.current?.focus({ preventScroll: true }); }, [clinic]);
  useEffect(() => {
    const access = providerAccess.read();
    setPilot(pilotInvitation() ?? access?.invitation);
    if (!access || !supabaseConfigured) return;
    let active = true;
    void getSupabase()!.auth.getUser().then(({ data: { user } }) => {
      if (!active || !user) return;
      setProviderUser(user);
      setClinic(true);
    });
    return () => { active = false; };
  }, [setClinic]);

  async function leaveClinic() {
    setMessage("");
    if (providerUser) {
      providerAccess.clear();
      const { error } = await getSupabase()!.auth.signOut();
      if (error) clearLocalAuthSession();
      setProviderUser(undefined);
    }
    setClinic(false);
  }

  function next(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!passwordsMatch(event, "access-lab-signup-password", "access-lab-signup-confirm")) {
      setError(true);
      return;
    }
    const fields = valuesOf(event.currentTarget);
    identity.current = {
      name: valueOf(fields, "name"), email: valueOf(fields, "email"), phone: valueOf(fields, "phone"),
      password: String(fields.get("access-lab-signup-password") ?? ""),
    };
    setMessage("");
    setClinic(true);
  }

  function reviewProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    profile.current = valuesOf(event.currentTarget);
    setStep("next");
  }

  async function finish(hours?: { days: FormDataEntryValue[]; start: string; end: string }) {
    const account = identity.current;
    const fields = profile.current;
    if (!(account || providerUser) || !fields) return;
    const company = valueOf(fields, "company");
    const details = {
      business_name: company, phone: account?.phone ?? valueOf(fields, "phone"),
      business_type: valueOf(fields, "Tipo de negócio") || "Clínica",
      document: valueOf(fields, "document"), company_phone: valueOf(fields, "company_phone"),
      company_email: valueOf(fields, "company_email"), city: valueOf(fields, "city"),
      state: valueOf(fields, "Estado"), requested_plan: "pro",
      pilot_invitation: pilot, terms_version: legalVersion,
      onboarding_priorities: fields.getAll("priority"),
      onboarding_schedule: hours,
      onboarding_profile: Object.fromEntries(profileLabels.map(label => [label, valueOf(fields, label)])),
    };
    await run(async () => {
      const db = getSupabase()!;
      if (!account) {
        const { data, error: updateError } = await db.auth.updateUser({ data: { ...details, full_name: valueOf(fields, "name") } });
        if (updateError) throw updateError;
        if (await openAccount(data.user, pilot) === "convite") { setMessage(refusedInvitation); return; }
        providerAccess.clear();
        router.replace("/inicio");
        return;
      }
      const { data, error: signupError } = await db.auth.signUp({
        email: account.email,
        password: account.password,
        options: {
          emailRedirectTo: authEmailRedirect(),
          captchaToken: await captcha.take(),
          data: { full_name: account.name, ...details },
        },
      });
      if (signupError || !data.user) throw signupError ?? new Error("Cadastro indisponível");
      if (data.session) {
        const { error } = await db.rpc("create_owned_business", { business_name: company, owner_name: account.name });
        if (error) {
          identity.current = null;
          setMessage("Conta criada. Entre para concluir o vínculo com a empresa.");
          setComplete(true);
          return;
        }
      }
      identity.current = null;
      setMessage(data.session ? "Conta criada. Entre para continuar."
        : "Confira seu e-mail para confirmar o cadastro antes de entrar.");
      setComplete(true);
    }, "Não foi possível concluir o cadastro. Confira os dados e tente novamente.");
  }

  const branding = (
    <div className="access-lab-signup-brand">
      {clinic && !complete && step === "profile" && (
        <button className="access-lab-text-button access-lab-signup-back" type="button" onClick={() => void leaveClinic()}>
          <ArrowLeft size={15} aria-hidden /> Voltar
        </button>
      )}
      <img className="access-lab-logo" src="/brand/doclin-transparent.png" width="2170" height="725" alt="DOCCLIN" />
      {captcha.widget}
    </div>
  );

  if (complete) {
    return <>{branding}<Result title="Cadastro recebido"><p>{message}</p><Link className="access-lab-primary" href={loginPath}>Voltar ao login</Link></Result></>;
  }

  if (step === "next") {
    return <>{branding}<Result title="Última etapa">
      <p>Se quiser, informe os dias e horários em que sua clínica atende.</p>
      <div className="access-lab-signup-actions access-lab-step-actions">
        <button className="access-lab-text-button" type="button" disabled={busy} onClick={() => void finish()}>Fazer depois</button>
        <button className="access-lab-primary" type="button" disabled={busy} onClick={() => setStep("schedule")}>
          <CalendarClock size={17} aria-hidden /> Configurar minha agenda
        </button>
      </div>
      <FieldMessage message={message} />
    </Result></>;
  }

  if (step === "schedule") {
    return <>{branding}<SignupSchedule busy={busy} onBack={() => setStep("next")} onSave={hours => void finish(hours)} /><FieldMessage message={message} /></>;
  }

  return (
    <>
      {branding}
      <header className="access-lab-heading access-lab-signup-header">
        <h1 ref={signupHeading} tabIndex={-1}>{clinic ? "Sobre sua clínica" : "Crie sua conta"}</h1>
        {providerUser && <p>Você entrou como {providerUser.email}. Faltam só os dados da clínica.</p>}
        {pilot && !clinic && <p>Convite do plano Pro por 2 meses. Use o mesmo e-mail em que você recebeu o convite.</p>}
      </header>
      <form className="access-lab-form access-lab-signup-form" hidden={clinic} onSubmit={next} onChange={() => setError(false)}>
        <label className="access-lab-field">
          <span>Nome do profissional</span>
          <input name="name" pattern={String.raw`.*\S.*`} autoComplete="name" placeholder="Nome completo" maxLength={120} required />
        </label>
        <EmailField />
        <label className="access-lab-field"><span>Telefone</span><input name="phone" type="tel" autoComplete="tel" maxLength={25} required /></label>
        <div className="access-lab-field-grid">
          <PasswordField id="access-lab-signup-password" isNew />
          <PasswordConfirmation id="access-lab-signup-confirm" error={error} />
        </div>
        <TermsField />
        <div className="access-lab-signup-actions access-lab-step-actions">
          <p className="access-lab-signup-login">Já tem uma conta? <Link href={pilot ? `${loginPath}?convite=${pilot}` : loginPath}>Entrar</Link></p>
          <button className="access-lab-primary" type="submit">Continuar <ArrowRight size={17} aria-hidden /></button>
        </div>
      </form>
      {!clinic && <AccountProviders disabled={busy} onChoose={choose} />}
      <form className="access-lab-form access-lab-signup-form access-lab-clinic-form" hidden={!clinic} onSubmit={reviewProfile}>
        {providerUser && <>
          <label className="access-lab-field">
            <span>Nome do profissional</span>
            <input name="name" pattern={String.raw`.*\S.*`} autoComplete="name" defaultValue={providerUser.user_metadata.full_name ?? providerUser.user_metadata.name ?? ""} maxLength={120} required />
          </label>
          <label className="access-lab-field"><span>Telefone</span><input name="phone" type="tel" autoComplete="tel" maxLength={25} required /></label>
        </>}
        <label className="access-lab-field">
          <span>Nome da clínica</span>
          <input name="company" autoComplete="organization" placeholder="Nome da clínica" maxLength={120} required pattern={String.raw`.*\S.*`} title="Informe o nome da clínica." />
        </label>
        <fieldset className="access-lab-priorities access-lab-clinic-priorities">
          <legend>Quais são suas maiores dificuldades hoje?</legend>
          <div>
            {priorities.map(({ id, label, icon: Icon }) => (
              <label key={id}>
                <input type="checkbox" name="priority" value={id} />
                <Icon size={19} aria-hidden />
                <span>{label}</span>
                <Check size={16} className="access-lab-priority-check" aria-hidden />
              </label>
            ))}
          </div>
        </fieldset>
        <details className="access-lab-clinic-profile">
          <summary>
            <span>Mais dados da clínica <small>Opcional</small></span>
            <ChevronDown size={17} aria-hidden />
          </summary>
          <div className="access-lab-field-grid">
            <label className="access-lab-field">
              <span>CNPJ ou CPF</span>
              <input name="document" placeholder="00.000.000/0000-00" maxLength={18} />
            </label>
            <SelectField label="Tipo de negócio" options={["Clínica", "Comércio", "Serviços", "Pet shop", "Consultoria", "Outro"]} />
            <label className="access-lab-field"><span>Telefone da empresa</span><input name="company_phone" type="tel" maxLength={25} /></label>
            <label className="access-lab-field"><span>E-mail da empresa</span><input name="company_email" type="email" maxLength={254} /></label>
            <label className="access-lab-field"><span>Cidade</span><input name="city" maxLength={120} /></label>
            <SelectField label="Estado" options={["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"]} />
            <SelectField label="Tempo de clínica" options={["Ainda vou abrir", "Menos de 1 ano", "1 a 3 anos", "4 a 10 anos", "Mais de 10 anos"]} />
            <SelectField label="Tamanho da equipe" options={["Atendo sozinho(a)", "2 a 5 pessoas", "6 a 10 pessoas", "11 pessoas ou mais"]} />
            <SelectField label="Já usa um sistema de gestão?" options={["Sim", "Não", "Uso planilhas"]} />
            <SelectField label="Faturamento mensal aproximado" options={["Até R$ 10 mil", "De R$ 10 mil a R$ 30 mil", "De R$ 30 mil a R$ 60 mil", "Acima de R$ 60 mil", "Prefiro informar depois"]} />
            <SelectField label="Atendimento mais frequente" options={["Clínica geral e prevenção", "Ortodontia", "Estética", "Implantes e próteses", "Atendimentos variados", "Outra área"]} />
            <SelectField label="Pacientes por semana" options={["Ainda não comecei", "Até 10", "11 a 25", "26 a 50", "Mais de 50", "Prefiro informar depois"]} />
          </div>
        </details>
        {providerUser && <TermsField />}
        <div className="access-lab-signup-actions access-lab-step-actions">
          <p className="access-lab-signup-login">Já tem uma conta? <Link href={pilot ? `${loginPath}?convite=${pilot}` : loginPath}>Entrar</Link></p>
          <button className="access-lab-primary" type="submit" disabled={busy}>Concluir cadastro <ArrowRight size={17} aria-hidden /></button>
        </div>
      </form>
      <FieldMessage message={message} />
    </>
  );
}

const weekdays = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

function SignupSchedule({ onBack, onSave, busy }: { onBack: () => void; onSave: (hours: { days: FormDataEntryValue[]; start: string; end: string }) => void; busy: boolean }) {
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => { heading.current?.focus(); }, []);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const days = fields.getAll("day");
    const start = String(fields.get("start"));
    const end = String(fields.get("end"));

    if (!days.length) {
      setError("Selecione pelo menos um dia de atendimento.");
      return;
    }
    if (end <= start) {
      setError("O horário de término precisa ser depois do início.");
      return;
    }
    onSave({ days, start, end });
  }

  return (
    <>
      <button className="access-lab-text-button access-lab-flow-back" type="button" onClick={onBack}>
        <ArrowLeft size={15} aria-hidden /> Voltar
      </button>
      <header className="access-lab-heading">
        <h1 ref={heading} tabIndex={-1}>Configure sua agenda</h1>
        <p>Defina um horário para os dias selecionados.</p>
      </header>
      <form className="access-lab-form access-lab-signup-form" onSubmit={save} onChange={() => setError("")}>
        <fieldset className="access-lab-priorities">
          <legend>Dias de atendimento</legend>
          <div>
            {weekdays.map((day) => (
              <label key={day}>
                <input type="checkbox" name="day" value={day} />
                <span>{day}</span>
                <Check size={16} className="access-lab-priority-check" aria-hidden />
              </label>
            ))}
          </div>
        </fieldset>
        <div className="access-lab-field-grid">
          <label className="access-lab-field">
            <span>Início</span>
            <input type="time" name="start" required />
          </label>
          <label className="access-lab-field">
            <span>Término</span>
            <input type="time" name="end" required />
          </label>
        </div>
        {error && <p className="access-lab-error" role="alert">{error}</p>}
        <div className="access-lab-signup-actions access-lab-step-actions access-lab-end-actions">
          <button className="access-lab-primary" type="submit" disabled={busy}>Salvar horários</button>
        </div>
      </form>
    </>
  );
}

const profileLabels = ["Tempo de clínica", "Tamanho da equipe", "Já usa um sistema de gestão?", "Faturamento mensal aproximado", "Atendimento mais frequente", "Pacientes por semana"];

type Invitation = {id:string;clinic:string;role:AccessRole;user:string;hasPassword?:boolean};
function Recovery({ reset, invite, onReset }: { reset: boolean; invite?:Invitation; onReset: () => void }) {
  const [step, setStep] = useState<"request" | "mail" | "complete">("request");
  const [error, setError] = useState(false);
  const resetHeading = useRef<HTMLHeadingElement>(null);
  const { busy, message, setMessage, run } = useAuthRequest();
  const captcha = useCaptcha();

  useEffect(() => { if (reset) resetHeading.current?.focus(); }, [reset]);

  async function requestLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = valueOf(valuesOf(event.currentTarget), "email");
    await run(async () => {
      const { error } = await getSupabase()!.auth.resetPasswordForEmail(email, { redirectTo: authEmailRedirect(), captchaToken: await captcha.take() });
      if (error) throw error;
      setStep("mail");
    }, "Não foi possível solicitar o link agora. Tente novamente.");
  }

  async function resetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reset) return;
    if (!invite?.hasPassword && !passwordsMatch(event, "access-lab-new-password", "access-lab-confirm")) { setError(true); return; }
    const password = String(valuesOf(event.currentTarget).get("access-lab-new-password") ?? "");
    await run(async () => {
      const auth = getSupabase()!.auth;
      if (invite) {
        const {data} = await auth.getUser();
        if (data.user?.id !== invite.user) throw new Error("Sessão inválida");
      }
      if (!invite?.hasPassword) {
        const { error } = await auth.updateUser({ password });
        if (error && !(invite && error.code==="same_password")) throw error;
      }
      if (invite) {
        const {data,error:acceptError}=await getSupabase()!.rpc("clinic_invitation",{accept_id:invite.id});
        if(acceptError || !data?.accepted) {
          setMessage("O convite não pôde ser aceito. Peça à clínica para conferir o prazo e o limite de usuários.");
          return;
        }
        await getSupabase()!.rpc("accept_terms",{version:legalVersion}).then(()=>undefined,()=>undefined);
        window.location.replace("/inicio");
        return;
      }
      // A saída encerra a sessão do link; a tela precisa continuar aqui para mostrar o resultado.
      onReset();
      const { error: signOutError } = await auth.signOut();
      if (signOutError) clearLocalAuthSession();
      setStep("complete");
    }, invite ? "Não foi possível aceitar o convite. Confira a senha e o link recebido." : "Não foi possível redefinir a senha. Verifique o link ou solicite outro.");
  }

  const backToLogin = (
    <Link className="access-lab-text-button access-lab-recovery-back" href={loginPath}>
      <ArrowLeft size={15} aria-hidden /> Voltar ao login
    </Link>
  );

  if (step === "mail") {
    return (
      <Result title="Confira sua caixa de entrada" mail>
        <p>Se houver uma conta para o e-mail informado, ela receberá um link para redefinir a senha.</p>
        <button className="access-lab-text-button" onClick={() => setStep("request")}>Informar outro e-mail</button>
        {backToLogin}
      </Result>
    );
  }

  if (step === "complete") {
    return (
      <Result title="Senha redefinida">
        <p>Você já pode entrar com a nova senha.</p>
        {backToLogin}
      </Result>
    );
  }

  return (
    <>
      <header className="access-lab-heading">
        <h1 ref={resetHeading} tabIndex={-1}>{invite?.hasPassword ? "Convite para a equipe" : invite ? "Crie sua senha" : !reset ? "Recupere sua senha" : "Crie uma nova senha"}</h1>
        <p>{invite ? `Você recebeu um convite para fazer parte da equipe de ${invite.clinic} como ${roleLabels[invite.role]}. ${invite.hasPassword ? "Seu acesso começa quando você aceitar o convite." : "Crie sua senha para aceitar e entrar."}` : !reset ? "Informe o e-mail usado no cadastro para receber o link de redefinição." : "Use pelo menos 8 caracteres e confirme a nova senha."}</p>
      </header>
      {!reset ? (
        <form key="request" className="access-lab-form" onSubmit={requestLink}>
          <EmailField />
          {captcha.widget}
          <button className="access-lab-primary" type="submit" disabled={busy}>Solicitar link <ArrowRight size={17} aria-hidden /></button>
        </form>
      ) : (
        <form key="password" className="access-lab-form" onSubmit={resetPassword} onChange={() => setError(false)}>
          {!invite?.hasPassword && <>
            <PasswordField id="access-lab-new-password" label="Nova senha" isNew />
            <PasswordConfirmation id="access-lab-confirm" error={error} />
          </>}
          {invite && <TermsField />}
          <button className="access-lab-primary" type="submit" disabled={busy}>{invite ? "Aceitar convite e entrar" : "Redefinir senha"}</button>
        </form>
      )}
      <FieldMessage message={message} />
      {backToLogin}
      {!reset && (
        <details className="access-lab-recovery-method">
          <summary>Uso Google, Microsoft ou Apple</summary>
          <p>Para recuperar a senha da sua conta Google, Microsoft ou Apple, acesse o próprio provedor. Depois, volte ao login e escolha o mesmo botão.</p>
        </details>
      )}
    </>
  );
}

export default function AccessLab({ screen }: { screen: Screen }) {
  const [isClinic, setClinic] = useState(false);
  const [invite,setInvite]=useState<Invitation>();
  const [checking,setChecking]=useState(screen==="entrar" && supabaseConfigured);
  const [invalid,setInvalid]=useState(false);
  const [reset, setReset] = useState(false);
  const passwordChanged = useRef(false);
  const [notice, setNotice] = useState("");
  const router = useRouter();
  const isSignup = screen === "cadastro";
  const isRecovery = screen === "recuperar-senha" || reset || !!invite;

  useEffect(() => {
    if (isSignup || !supabaseConfigured) return;
    const params = new URLSearchParams(window.location.hash.slice(1));
    const fromInvite = params.get("type")==="invite";
    const fromRecovery = params.get("type")==="recovery";
    const expired = params.has("error") || new URLSearchParams(window.location.search).has("error");
    // Os links de e-mail trazem o tipo; a volta do provedor, não.
    const access = !params.has("type") && (expired || params.has("access_token")) ? providerAccess.read() : null;
    let active=true,leaving=false;
    const db=getSupabase()!;
    const {data}=db.auth.onAuthStateChange(event=>{
      if(event==="PASSWORD_RECOVERY") setReset(true);
      if(event==="SIGNED_OUT" && !passwordChanged.current) {setInvite(undefined);setReset(false);}
    });
    async function inspect(){
      try {
        const {data:{session},error}=await db.auth.getSession();
        if(!active) return;
        if(access && (expired || error || !session)){
          providerAccess.clear();
          setNotice(`O acesso com ${access.provider} não foi concluído. Tente novamente ou use e-mail e senha.`);
          return;
        }
        if(expired || error || ((fromInvite||fromRecovery) && (!session || session.access_token!==params.get("access_token")))){
          setInvalid(true);return;
        }
        if(!session) return;
        const {data:pending,error:failed}=await db.rpc("clinic_invitation",{accept_id:null});
        if(!active) return;
        if(pending && !fromRecovery) setInvite({...pending,hasPassword:!!access || !fromInvite && pending.hasPassword,user:session.user.id});
        else if(fromInvite || failed && fromRecovery) setInvalid(true);
        else if(fromRecovery) setReset(true);
        else if(access) {
          if(failed) throw failed;
          const next=await openAccount(session.user,access.invitation);
          if(!active) return;
          if(next!=="cadastro") providerAccess.clear();
          if(next==="convite") {setNotice(refusedInvitation);return;}
          leaving=true;
          router.replace(`/${next}`);
        }
      } catch(error) {
        if(!access) throw error;
        if(active) setNotice("Não foi possível concluir o acesso agora. Tente novamente.");
      } finally { if(active && !leaving) setChecking(false); }
    }
    void inspect().catch(()=>{if(active)setInvalid(true);});
    return ()=>{active=false;data.subscription.unsubscribe();};
  }, [isSignup, router]);

  return (
    <main className="gest-redesign access-lab">
      <div className="gest-compact-page access-lab-frame">
        {isSignup ? (
          <section className="access-lab-signup" aria-label="Cadastro DOCCLIN">
            <div className="access-lab-signup-layout" data-clinic={isClinic}>
              <aside className="access-lab-visual access-lab-signup-visual">
                <div className="access-lab-visual-copy">
                  <h2>{isClinic ? "Prepare sua clínica" : "Seu acesso"}</h2>
                  <p>{isClinic ? "Escolha suas prioridades para começar a organizar a gestão." : "Use seu e-mail profissional ou uma conta que você já utiliza."}</p>
                </div>
                <img
                  src={isClinic ? "/laboratorio/acesso/cadastro-clinica.jpg" : "/laboratorio/acesso/cadastro-acesso-centro.jpg"}
                  width="1080"
                  height="1080"
                  alt=""
                />
              </aside>
              <div className="access-lab-signup-card">
                <Signup clinic={isClinic} setClinic={setClinic} />
              </div>
            </div>
          </section>
        ) : (
          <div className="access-lab-card">
            <aside className="access-lab-visual" aria-label={isRecovery ? "Recuperação de acesso" : "Gestão odontológica"}>
              <div className="access-lab-visual-copy">
                {invite ? <><h2>Boas-vindas ao DOCCLIN</h2><p>Seu acesso à equipe começa aqui.</p></> : isRecovery ? (
                  <>
                    <h2>Volte a acessar<br /> sua clínica.</h2>
                    <p>Redefina sua senha pelo e-mail cadastrado.</p>
                  </>
                ) : (
                  <>
                    <h2>Sua clínica,<br /> bem organizada.</h2>
                    <p>Agenda, prontuário e financeiro no mesmo lugar.</p>
                  </>
                )}
              </div>
              <img src={isRecovery ? "/laboratorio/acesso/recuperacao-tablet-olhares.jpg" : "/laboratorio/acesso/equipe-com-prancheta.jpg"} width="1080" height="1080" alt="" />
            </aside>
            <section className="access-lab-panel" aria-label="Acesso ao DOCCLIN">
              <div className="access-lab-panel-inner">
                <img className="access-lab-logo" src="/brand/doclin-transparent.png" width="2170" height="725" alt="DOCCLIN" />
                {checking ? <p role="status">Verificando seu acesso…</p> : invalid ? (
                  <Result title="Link indisponível"><p>O link expirou ou já foi usado. Solicite um novo link para definir sua senha.</p><Link href={recoveryPath} className="access-lab-text-button">Solicitar novo link</Link></Result>
                ) : isRecovery ? <Recovery reset={reset || !!invite} invite={invite} onReset={() => { passwordChanged.current = true; }}/> : <Login notice={notice} />}
              </div>
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
