"use client";

import { ArrowLeft, ArrowRight, CalendarClock, Check, ChevronDown, ClipboardList, Eye, EyeOff, FlaskConical, Mail, RotateCcw, UserPlus, Users, Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ClientSelect } from "../../inicio/ClientSelect";
import AccountProviders, { type AccountProvider } from "./AccountProviders";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

const basePath = "/laboratorio/acesso";
const priorities = [
  { id: "Reduzir faltas e organizar a agenda", label: "Agenda e faltas", icon: CalendarClock },
  { id: "Manter prontuários em dia", label: "Prontuários", icon: ClipboardList },
  { id: "Controlar custos e definir preços", label: "Custos e preços", icon: Wallet },
  { id: "Atrair e manter pacientes", label: "Atrair pacientes", icon: UserPlus },
  { id: "Acompanhar retornos de pacientes", label: "Retornos", icon: RotateCcw },
  { id: "Organizar a rotina da equipe", label: "Rotina da equipe", icon: Users },
];

const screens = [
  { id: "entrar", href: basePath, label: "Login" },
  { id: "cadastro", href: `${basePath}/cadastro`, label: "Cadastro 1" },
  { id: "clinica", href: `${basePath}/cadastro?etapa=clinica`, label: "Cadastro 2" },
  { id: "recuperar-senha", href: `${basePath}/recuperar-senha`, label: "Recuperar senha" },
] as const;

type Screen = (typeof screens)[number]["id"];

const passwordRules = [
  { label: "8 caracteres", matches: (value: string) => value.length >= 8 },
  { label: "Um número", matches: (value: string) => /[0-9]/.test(value) },
  { label: "Um símbolo", matches: (value: string) => /[^\p{L}\p{N}\s]/u.test(value) },
];
const passwordLevels = ["Fraca", "Média", "Forte"];

const signupPasswordRules = [
  ...passwordRules,
  { label: "Uma letra", matches: (value: string) => /\p{L}/u.test(value) },
];

function PasswordRequirements({ value, id, signup = false }: { value: string; id: string; signup?: boolean }) {
  const rules = signup ? signupPasswordRules : passwordRules;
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

function PasswordField({ label = "Senha", isNew = false, id, signup = false }: { label?: string; isNew?: boolean; id?: string; signup?: boolean }) {
  const [visible, setVisible] = useState(false);
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const rules = signup ? signupPasswordRules : passwordRules;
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
          type={visible ? "text" : "password"}
          autoComplete={isNew ? "new-password" : "current-password"}
          minLength={isNew ? 8 : undefined}
          aria-describedby={descriptionId || undefined}
          aria-invalid={invalid || undefined}
          onInvalid={signup ? (event) => {
            event.preventDefault();
            setInvalid(true);
            event.currentTarget.focus();
          } : undefined}
          onChange={isNew ? ({ currentTarget }) => {
            const nextValue = currentTarget.value;
            setValue(nextValue);
            setInvalid(false);
            currentTarget.setCustomValidity(nextValue && !rules.every(({ matches }) => matches(nextValue))
              ? signup
                ? "Use pelo menos 8 caracteres, uma letra, um número e um símbolo."
                : "Use pelo menos 8 caracteres, um número e um símbolo."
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
      {showRequirements && <PasswordRequirements value={value} id={`${inputId}-requisitos`} signup={signup} />}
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
      <input ref={email} type="email" autoComplete="email" placeholder="nome@exemplo.com" maxLength={254} required />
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

function Login() {
  const [entry, setEntry] = useState<"email" | AccountProvider | null>(null);
  if (entry) {
    return (
      <Result title="Entrada simulada">
        <p>{entry === "email" ? "Esta é a confirmação da prévia." : `Você escolheu entrar com ${entry} no laboratório.`} Nenhuma sessão foi criada.</p>
        <button className="access-lab-primary" onClick={() => setEntry(null)}>Voltar ao login</button>
      </Result>
    );
  }

  return (
    <>
      <header className="access-lab-heading">
        <h1>Entre na sua conta</h1>
      </header>
      <form className="access-lab-form" onSubmit={(event) => { event.preventDefault(); setEntry("email"); }}>
        <EmailField focusOnMount />
        <PasswordField />
        <Link className="access-lab-forgot" href={`${basePath}/recuperar-senha`}>Esqueci minha senha</Link>
        <button className="access-lab-primary" type="submit">Entrar <ArrowRight size={17} aria-hidden /></button>
      </form>
      <AccountProviders onChoose={setEntry} />
      <p className="access-lab-footer">Primeiro acesso? <Link href={`${basePath}/cadastro`}>Criar conta</Link></p>
    </>
  );
}

function SelectField({ label, options }: { label: string; options: string[] }) {
  const [value, setValue] = useState("Selecione");
  return <ClientSelect label={label} value={value} onChange={setValue} options={options} labelTrigger />;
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
        <input id={id} type="password" autoComplete="new-password" maxLength={128} required aria-invalid={error} aria-describedby={error ? `${id}-erro` : undefined} />
      </label>
      {error && <p className="access-lab-error" id={`${id}-erro`} role="alert">As duas senhas precisam ser iguais.</p>}
    </>
  );
}

function Signup({ clinic }: { clinic: boolean }) {
  const router = useRouter();
  const [provider, setProvider] = useState<AccountProvider | null>(null);
  const [step, setStep] = useState<"signup" | "next" | "schedule" | "complete">("signup");
  const [selectedPriorities, setSelectedPriorities] = useState<FormDataEntryValue[]>([]);
  const [schedule, setSchedule] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const signupHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    setStep("signup");
    setSchedule(null);
    setSelectedPriorities([]);
  }, [clinic]);

  useEffect(() => {
    signupHeading.current?.focus({ preventScroll: true });
  }, [clinic]);

  function next(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!passwordsMatch(event, "access-lab-signup-password", "access-lab-signup-confirm")) {
      setError(true);
      return;
    }
    setProvider(null);
    router.push(`${basePath}/cadastro?etapa=clinica`);
  }

  const branding = (
    <div className="access-lab-signup-brand">
      {clinic && step === "signup" && (
        <Link className="access-lab-text-button access-lab-signup-back" href={`${basePath}/cadastro`}>
          <ArrowLeft size={15} aria-hidden /> Voltar
        </Link>
      )}
      <img className="access-lab-logo" src="/brand/doclin-transparent.png" width="2170" height="725" alt="DOCCLIN" />
    </div>
  );

  if (clinic && step === "schedule") {
    return (
      <>
        {branding}
        <SignupSchedule onBack={() => setStep("next")} onSave={(hours) => {
          setSchedule(hours);
          setStep("complete");
        }} />
      </>
    );
  }

  if (clinic && step !== "signup") {
    return (
      <>
        {branding}
        <Result key={step} title={step === "next" ? "Cadastro concluído" : "Tudo pronto"}>
          {step === "next" ? (
            <>
              <p>Defina os dias e horários de atendimento para preparar a agenda da clínica.</p>
              <div className="access-lab-signup-actions access-lab-step-actions">
                <button className="access-lab-text-button" type="button" onClick={() => setStep("complete")}>Fazer depois</button>
                <button className="access-lab-primary" type="button" onClick={() => setStep("schedule")}>
                  <CalendarClock size={17} aria-hidden /> Configurar minha agenda
                </button>
              </div>
            </>
          ) : (
            <>
              {schedule && <p><strong>Horário de atendimento</strong><br />{schedule}</p>}
              {selectedPriorities.includes(priorities[0].id) && <p><strong>Agenda e faltas</strong><br />Configure lembretes de confirmação em Mensagens.</p>}
              {selectedPriorities.includes(priorities[4].id) && <p><strong>Retornos</strong><br />Defina em Mensagens quando lembrar os pacientes de agendar o retorno.</p>}
              <p>Cadastro simulado no laboratório.</p>
              <Link className="access-lab-primary" href={basePath}>Voltar ao login</Link>
            </>
          )}
        </Result>
      </>
    );
  }

  return (
    <>
      {branding}
      <header className="access-lab-heading access-lab-signup-header">
        <h1 ref={signupHeading} tabIndex={-1}>{clinic ? "Sobre sua clínica" : "Crie sua conta"}</h1>
      </header>
      <form className="access-lab-form access-lab-signup-form" hidden={clinic} onSubmit={next} onChange={() => setError(false)}>
        <label className="access-lab-field">
          <span>Nome do profissional</span>
          <input autoComplete="name" placeholder="Nome completo" maxLength={120} required />
        </label>
        <EmailField />
        <div className="access-lab-field-grid">
          <PasswordField id="access-lab-signup-password" isNew signup />
          <PasswordConfirmation id="access-lab-signup-confirm" error={error} />
        </div>
        <div className="access-lab-signup-actions access-lab-step-actions">
          <p className="access-lab-signup-login">Já tem uma conta? <Link href={basePath}>Entrar</Link></p>
          <button className="access-lab-primary" type="submit">Continuar <ArrowRight size={17} aria-hidden /></button>
        </div>
      </form>
      {!clinic && <AccountProviders onChoose={(choice) => {
        setProvider(choice);
        router.push(`${basePath}/cadastro?etapa=clinica`);
      }} />}
      <form className="access-lab-form access-lab-signup-form access-lab-clinic-form" hidden={!clinic} onSubmit={(event) => {
        event.preventDefault();
        setSelectedPriorities(new FormData(event.currentTarget).getAll("priority"));
        setStep("next");
      }}>
        {provider && (
          <p className="access-lab-provider-profile" role="status">
            <strong>Conta de exemplo · {provider}</strong>
            <span>Profissional de teste · profissional@example.com</span>
          </p>
        )}
        <label className="access-lab-field">
          <span>Nome da clínica</span>
          <input autoComplete="organization" placeholder="Nome da clínica" maxLength={120} required pattern={String.raw`.*\S.*`} title="Informe o nome da clínica." />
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
              <span>CNPJ</span>
              <input placeholder="00.000.000/0000-00" maxLength={18} />
            </label>
            <SelectField label="Tempo de clínica" options={["Ainda vou abrir", "Menos de 1 ano", "1 a 3 anos", "4 a 10 anos", "Mais de 10 anos"]} />
            <SelectField label="Tamanho da equipe" options={["Atendo sozinho(a)", "2 a 5 pessoas", "6 a 10 pessoas", "11 pessoas ou mais"]} />
            <SelectField label="Já usa um sistema de gestão?" options={["Sim", "Não", "Uso planilhas"]} />
            <SelectField label="Faturamento mensal aproximado" options={["Até R$ 10 mil", "De R$ 10 mil a R$ 30 mil", "De R$ 30 mil a R$ 60 mil", "Acima de R$ 60 mil", "Prefiro informar depois"]} />
            <SelectField label="Atendimento mais frequente" options={["Clínica geral e prevenção", "Ortodontia", "Estética", "Implantes e próteses", "Atendimentos variados", "Outra área"]} />
            <SelectField label="Pacientes por semana" options={["Ainda não comecei", "Até 10", "11 a 25", "26 a 50", "Mais de 50", "Prefiro informar depois"]} />
          </div>
        </details>
        <div className="access-lab-signup-actions access-lab-step-actions">
          <p className="access-lab-signup-login">Já tem uma conta? <Link href={basePath}>Entrar</Link></p>
          <button className="access-lab-primary" type="submit">Concluir cadastro <ArrowRight size={17} aria-hidden /></button>
        </div>
      </form>
    </>
  );
}

const weekdays = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

function SignupSchedule({ onBack, onSave }: { onBack: () => void; onSave: (hours: string) => void }) {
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
    onSave(`${days.join(", ")} · ${start} às ${end}`);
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
          <button className="access-lab-primary" type="submit">Salvar horários</button>
        </div>
      </form>
    </>
  );
}

function Recovery() {
  const [step, setStep] = useState<"request" | "mail" | "password" | "complete">("request");
  const [error, setError] = useState(false);
  const resetHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (step === "password") resetHeading.current?.focus();
  }, [step]);

  function resetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!passwordsMatch(event, "access-lab-new-password", "access-lab-confirm")) {
      setError(true);
      return;
    }
    setStep("complete");
  }

  const backToLogin = (
    <Link className="access-lab-text-button access-lab-recovery-back" href={basePath}>
      <ArrowLeft size={15} aria-hidden /> Voltar ao login
    </Link>
  );

  if (step === "mail") {
    return (
      <Result title="Confira sua caixa de entrada" mail>
        <p>Se houver uma conta para o e-mail informado, ela receberá um link para redefinir a senha. No laboratório, o envio é simulado.</p>
        <button className="access-lab-primary" onClick={() => setStep("password")}>Simular abertura do link</button>
        <button className="access-lab-text-button" onClick={() => setStep("request")}>Informar outro e-mail</button>
        {backToLogin}
      </Result>
    );
  }

  if (step === "complete") {
    return (
      <Result title="Redefinição simulada">
        <p>Você chegou ao fim da recuperação. Nenhuma senha real foi alterada.</p>
        {backToLogin}
      </Result>
    );
  }

  return (
    <>
      <header className="access-lab-heading">
        <h1 ref={resetHeading} tabIndex={-1}>{step === "request" ? "Recupere sua senha" : "Crie uma nova senha"}</h1>
        <p>{step === "request" ? "Informe o e-mail usado no cadastro para receber o link de redefinição." : "Use pelo menos 8 caracteres e confirme a nova senha."}</p>
      </header>
      {step === "request" ? (
        <form key="request" className="access-lab-form" onSubmit={(event) => { event.preventDefault(); setStep("mail"); }}>
          <EmailField />
          <button className="access-lab-primary" type="submit">Solicitar link <ArrowRight size={17} aria-hidden /></button>
        </form>
      ) : (
        <form key="password" className="access-lab-form" onSubmit={resetPassword} onChange={() => setError(false)}>
          <PasswordField id="access-lab-new-password" label="Nova senha" isNew />
          <PasswordConfirmation id="access-lab-confirm" error={error} />
          <button className="access-lab-primary" type="submit">Redefinir senha</button>
        </form>
      )}
      {backToLogin}
      {step === "request" && (
        <details className="access-lab-recovery-method">
          <summary>Uso Google, Microsoft ou Apple</summary>
          <p>Se você criou a conta com um desses serviços, volte ao login e use o mesmo botão. Caso tenha esquecido a senha dessa conta, recupere o acesso pelo próprio serviço.</p>
        </details>
      )}
    </>
  );
}

export default function AccessLab({ screen }: { screen: Screen }) {
  const isSignup = screen === "cadastro" || screen === "clinica";
  const isRecovery = screen === "recuperar-senha";
  const isClinic = screen === "clinica";

  return (
    <main className="gest-redesign access-lab">
      <div className="gest-compact-page access-lab-frame">
        <header className="access-lab-topbar">
          <Link href="/laboratorio" className="access-lab-back"><ArrowLeft size={16} aria-hidden /> Laboratório</Link>
          <nav className="access-lab-navigation" aria-label="Telas da prévia">
            {screens.map(({ id, href, label }) => (
              <Link key={id} href={href} aria-current={id === screen ? "page" : undefined}>{label}</Link>
            ))}
          </nav>
          <span className="access-lab-preview-label"><FlaskConical size={15} aria-hidden /> Prévia interativa</span>
        </header>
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
                <Signup clinic={isClinic} />
              </div>
            </div>
          </section>
        ) : (
          <div className="access-lab-card">
            <aside className="access-lab-visual" aria-label={isRecovery ? "Recuperação de acesso" : "Gestão odontológica"}>
              <div className="access-lab-visual-copy">
                {isRecovery ? (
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
                {screen === "entrar" && <Login />}
                {screen === "recuperar-senha" && <Recovery />}
              </div>
            </section>
          </div>
        )}
        <p className="access-lab-note">Ambiente de teste. Use dados fictícios.</p>
      </div>
    </main>
  );
}
