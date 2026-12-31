"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import DecryptedText from "./components/DecryptedText";
import Particles from "./components/Particles";
import SiteFooter, { Brand } from "./components/SiteFooter";
import { company } from "../lib/company";
import { plans, pricesNotice } from "../lib/plans";

const navItems = ["Início", "Agenda", "Pacientes", "Prontuário", "Mensagens", "CRM", "Catálogo", "Estoque", "Documentos", "Financeiro", "Equipe"];
const steps = [
  { label: "Passo 1", title: "Crie sua conta", text: "Informe seus dados e os da clínica. Um e-mail confirma o cadastro." },
  { label: "Passo 2", title: "Aguarde a liberação", text: "Nossa equipe confere o cadastro antes de liberar o uso com pacientes." },
  { label: "Passo 3", title: "Convide a equipe", text: "Cada pessoa recebe um convite por e-mail e entra com o próprio acesso." },
  { label: "Passo 4", title: "Comece pela agenda", text: "Cadastre pacientes, serviços e horários e registre a primeira consulta." },
];

/** Desenhos das telas. Nomes e números são fictícios, por isso o leitor de tela recebe só a descrição. */
function Dashboard() {
  return <div className="product-window" role="img" aria-label="Ilustração da tela inicial, com indicadores, visão financeira e próximas consultas">
    <div className="window-bar"><div><i/><i/><i/></div><span>DOCCLIN</span><b>•••</b></div>
    <div className="window-body">
      <div className="app-sidebar"><div className="app-mark">D</div>{navItems.map((item,i)=><div className={i===0?"on":""} key={item}><i>{["⌂","◷","♙","✚","◇","⌁","◫","◈","▤","↗","♧"][i]}</i><span>{item}</span></div>)}<div className="app-settings">⚙ <span>Configurações</span></div></div>
      <div className="app-main">
        <div className="app-top"><span>⌕ &nbsp; Buscar no DOCCLIN</span><div>◌ <b>MC</b></div></div>
        <div className="app-welcome"><div><small>EXEMPLO</small><h3>Bom dia, Marina.</h3></div><span className="app-action">+ Novo agendamento</span></div>
        <div className="app-metrics"><article><span>Recebido no mês</span><strong>R$ 18.450</strong><small>32 parcelas</small></article><article><span>Consultas hoje</span><strong>9</strong><small>2 a confirmar</small></article><article><span>Pacientes ativos</span><strong>214</strong><small>6 novos</small></article></div>
        <div className="app-panels"><div className="app-chart"><header><span>Visão financeira</span><small>6 meses⌄</small></header><div className="chart-lines"><i/><i/><i/><div className="chart-wave">⌁</div></div><footer><span>● Receitas</span><span>● Despesas</span></footer></div><div className="app-tasks"><header><span>Próximas consultas</span><small>Ver agenda</small></header>{["Limpeza","Avaliação","Restauração","Retorno"].map((x,i)=><div key={x}><i className={i===0?"done":""}>{i===0?"✓":""}</i><span>{x}<small>{["09:30 · Paciente A","11:00 · Paciente B","14:30 · Paciente C","16:00 · Paciente D"][i]}</small></span></div>)}</div></div>
      </div>
    </div>
  </div>;
}

function FeatureVisual({ kind }: { kind: "timeline" | "chart" | "calendar" | "kanban" | "files" }) {
  if(kind==="timeline") return <div className="v-timeline" role="img" aria-label="Ilustração de um histórico: avaliação, tratamento e retorno"><span>Avaliação</span><i/><span>Tratamento</span><i/><span>Retorno</span></div>;
  if(kind==="chart") return <div className="v-bars" role="img" aria-label="Ilustração de um gráfico de barras">{[40,62,48,75,68,92,81].map((h,i)=><i key={i} style={{height:`${h}%`}}/>)}</div>;
  if(kind==="calendar") return <div className="v-calendar" role="img" aria-label="Ilustração de um calendário com dias ocupados"><header>Agenda do mês <span>‹ &nbsp; ›</span></header><div>{Array.from({length:21},(_,i)=><i className={[3,8,13,18].includes(i)?"busy":""} key={i}>{i+6}</i>)}</div></div>;
  if(kind==="kanban") return <div className="v-kanban" role="img" aria-label="Ilustração de contatos em três etapas: novos, em conversa e agendados"><div><small>NOVOS</small><span>Contato 1<b>Clareamento</b></span><span>Contato 2<b>Avaliação</b></span></div><div><small>EM CONVERSA</small><span>Contato 3<b>Implante</b></span></div><div><small>AGENDADOS</small><span>Contato 4<b>Limpeza</b></span></div></div>;
  return <div className="v-files" role="img" aria-label="Ilustração de arquivos anexados"><span><i>PDF</i> Termo_assinado.pdf <b>2,4 MB</b></span><span><i>IMG</i> Radiografia.png <b>1,1 MB</b></span><span><i>IMG</i> Comprovante.png <b>840 KB</b></span></div>;
}

function FlowDemo({ kind }: { kind: "agenda" | "consulta" | "acessos" }) {
  if(kind==="agenda") return <div className="plan-demo standard-demo" role="img" aria-label="Ilustração da agenda do dia com consultas e resumo da semana"><div className="demo-chrome"><i/><i/><i/><span>DOCCLIN / agenda</span></div><div className="std-layout"><div className="std-rail"><b>D</b>{["⌂","◷","♙","↗","◫","▤"].map((x,i)=><i className={i===1?"on":""} key={i}>{x}</i>)}</div><div className="std-main"><header><div><small>AGENDA</small><strong>Hoje na clínica</strong></div><span>+ Agendar</span></header><section className="std-kpis"><article><small>Consultas</small><b>9</b><i>7 confirmadas</i></article><article><small>Encaixes</small><b>1</b><i>com aviso</i></article><article><small>Retornos</small><b>3</b><i>a combinar</i></article></section><section className="std-bottom"><div><header>Horários <span>Ver dia</span></header>{["09:30 Limpeza","11:00 Avaliação","14:30 Restauração"].map(x=><p key={x}>{x}</p>)}</div><div><header>Semana</header><div className="mini-columns">{[42,68,55,82,70,94].map((h,i)=><i style={{height:`${h}%`}} key={i}/>)}</div></div></section></div></div></div>;
  if(kind==="consulta") return <div className="plan-demo plus-demo" role="img" aria-label="Ilustração: ao finalizar a consulta, o valor vai para o Financeiro e o material sai do Estoque"><div className="demo-chrome"><i/><i/><i/><span>DOCCLIN / consulta</span></div><div className="plus-canvas"><div className="flow-start"><small>QUANDO</small><b>A consulta é finalizada</b><span>Prontuário</span></div><i className="flow-line line-a"/><div className="flow-node node-mail"><small>ENTÃO</small><b>O valor é lançado</b><span>Financeiro</span></div><i className="flow-line line-b"/><div className="flow-node node-stock"><small>E TAMBÉM</small><b>O material é baixado</b><span>Estoque</span></div><div className="plus-stat"><small>RETORNO</small><b>30 dias</b><span>vira tarefa da equipe</span></div></div></div>;
  return <div className="plan-demo pro-demo" role="img" aria-label="Ilustração de perfis de acesso e da lista de alterações"><div className="demo-chrome"><i/><i/><i/><span>DOCCLIN / equipe e acessos</span></div><div className="pro-layout"><div className="pro-sidebar"><b>Perfis</b><span className="selected">Diretor <i>●</i></span><span>Administrador <i>●</i></span><span>Dentista <i>●</i></span><span>Recepcionista <i>●</i></span></div><div className="pro-main"><header><div><small>ACESSO POR ÁREA</small><b>Recepcionista</b></div><span>Editar</span></header><div className="pro-kpis"><span><small>Agenda e pacientes</small><b>Liberado</b></span><span><small>Prontuário e Financeiro</small><b>Bloqueado</b></span></div><div className="audit-list"><header>Registro de alterações</header><p><i>D</i><b>Permissão alterada</b><small>há 4 min</small></p><p><i>A</i><b>Convite enviado</b><small>há 12 min</small></p><p><i>R</i><b>Agenda atualizada</b><small>há 28 min</small></p></div></div></div></div>;
}

export default function Home() {
  const landingRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = landingRef.current;
    if (!root) return;
    const targets = Array.from(root.querySelectorAll<HTMLElement>("[data-reveal]"));
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      targets.forEach(target => target.classList.add("is-visible"));
      return;
    }
    root.classList.add("reveal-enabled");
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    }), { threshold: 0.14, rootMargin: "0px 0px -8% 0px" });
    targets.forEach(target => observer.observe(target));
    return () => observer.disconnect();
  }, []);
  return <div className="landing" ref={landingRef}>
    <a className="skip-link" href="#conteudo">Ir para o conteúdo</a>
    <div className="dark-hero">
      <header className="n-header n-wrap"><Brand/><nav aria-label="Seções da página"><a href="#produto">Produto</a><a href="#rotina">Rotina</a><a href="#comecar">Como começar</a><a href="#planos">Planos</a></nav><div><Link href="/entrar">Entrar</Link><Link className="n-pill light-pill" href="/cadastro">Criar conta</Link></div></header>
      <div className="hero-particles" aria-hidden="true"><Particles particleColors={["#ffffff","#d8e7ff","#8fb7ff","#737980"]} particleCount={260} particleSpread={10} speed={0.045} particleBaseSize={118} sizeRandomness={1.15} cameraDistance={18} alphaParticles disableRotation={false} pixelRatio={1.35}/></div>
      <main id="conteudo" tabIndex={-1} className="n-wrap hero-center"><span className="mono-label">GESTÃO PARA CLÍNICAS ODONTOLÓGICAS</span><h1>A clínica inteira.<br/><em><DecryptedText text="Em um só ritmo." speed={34} sequential revealDirection="center" animateOn="view" characters="DOCCLIN0123456789#$%&*" className="decrypt-revealed" encryptedClassName="decrypt-encrypted" /></em></h1><p>Agenda, pacientes, prontuário, estoque, financeiro e equipe em um só sistema, cada pessoa com o seu acesso.</p><div className="center-actions"><Link className="n-pill white-pill" href="/cadastro">Criar conta <span aria-hidden="true">↗</span></Link><a href="#produto">Conhecer o DOCCLIN <span aria-hidden="true">↓</span></a></div></main>
      <div className="n-wrap hero-product"><Dashboard/><p className="demo-note">Telas ilustrativas, com dados fictícios.</p></div>
      <div className="n-wrap proof-row"><span>Um acesso para cada função</span><div><b>Diretor</b><b>Administrador</b><b>Dentista</b><b>Recepcionista</b></div></div>
    </div>

    <section className="product-intro n-wrap" id="produto" data-reveal="up"><span className="mono-label dark-label">O SISTEMA</span><h2>Feito para a rotina real<br/>da clínica.</h2><p>O que acontece na consulta aparece<br/>na agenda, no estoque e no financeiro.</p></section>

    <section className="chrome-grid n-wrap" aria-label="Áreas do sistema">
      <article className="chrome-card wide-card" data-reveal="scale"><div className="card-copy"><span>01 · INÍCIO</span><h3>O dia começa<br/>com contexto.</h3><p>Pendências, consultas e caixa na primeira tela, conforme o acesso de cada um.</p></div><div className="overview-demo" role="img" aria-label="Ilustração de indicadores do dia"><div className="od-metrics"><span><small>Consultas</small><b>9</b></span><span><small>Retornos</small><b>3</b></span><span><small>A receber</small><b>R$ 2.450</b></span></div><div className="od-chart"><i/><i/><i/><b>⌁</b></div></div></article>
      <article className="chrome-card" data-reveal="scale"><div className="card-copy"><span>02 · PRONTUÁRIO</span><h3>O histórico do paciente em ordem.</h3><p>Anamnese, odontograma, atendimentos e documentos.</p></div><FeatureVisual kind="timeline"/></article>
      <article className="chrome-card" data-reveal="scale"><div className="card-copy"><span>03 · RELATÓRIOS</span><h3>Respostas,<br/>não planilhas.</h3><p>Receitas, despesas e atendimentos por período.</p></div><FeatureVisual kind="chart"/></article>
      <article className="chrome-card tall-card" data-reveal="scale"><div className="card-copy"><span>04 · AGENDA</span><h3>Horário ocupado gera aviso.</h3><p>O encaixe continua possível, por escolha da equipe.</p></div><FeatureVisual kind="calendar"/></article>
      <article className="chrome-card" data-reveal="scale"><div className="card-copy"><span>05 · DOCUMENTOS</span><h3>Cada arquivo no lugar certo.</h3><p>PDF e imagens de até 10 MB, com acesso restrito à clínica.</p></div><FeatureVisual kind="files"/></article>
      <article className="chrome-card wide-card" data-reveal="scale"><div className="card-copy"><span>06 · CRM</span><h3>Do primeiro contato<br/>à consulta marcada.</h3><p>Acompanhe quem procurou a clínica e o que falta responder.</p></div><FeatureVisual kind="kanban"/></article>
    </section>

    <section className="plan-story" id="rotina">
      <div className="n-wrap plan-story-intro" data-reveal="up"><span className="mono-label dark-label">NA ROTINA</span><h2>Do agendamento<br/>ao recebimento.</h2><p>As áreas conversam entre si, para a equipe não digitar a mesma informação duas vezes.</p></div>
      <article className="plan-chapter standard-chapter" data-reveal="up"><div className="n-wrap plan-chapter-grid"><div className="chapter-copy"><span className="chapter-number" aria-hidden="true" data-number="01"/><small>RECEPÇÃO</small><h3>Agenda e pacientes<br/>lado a lado.</h3><p>A recepção marca, confirma e acompanha retornos sem abrir o prontuário.</p><ul><li>Agenda por dia, semana e mês</li><li>Cadastro e histórico do paciente</li><li>Tarefas e retornos</li><li>Mensagens, com o WhatsApp da clínica conectado</li></ul></div><FlowDemo kind="agenda"/></div></article>
      <article className="plan-chapter plus-chapter" data-reveal="up"><div className="n-wrap plan-chapter-grid reverse-grid"><FlowDemo kind="consulta"/><div className="chapter-copy"><span className="chapter-number" aria-hidden="true" data-number="02"/><small>CONSULTA</small><h3>O atendimento termina.<br/><em>O registro também.</em></h3><p>Ao finalizar a consulta, os serviços vão para o Financeiro e os materiais usados saem do Estoque.</p><ul><li>Anamnese, odontograma e mapa facial</li><li>Serviços e materiais do catálogo</li><li>Data de retorno para a equipe acompanhar</li><li>Documentos e anexos do paciente</li></ul></div></div></article>
      <article className="plan-chapter pro-chapter" data-reveal="up"><div className="n-wrap plan-chapter-grid"><div className="chapter-copy"><span className="chapter-number" aria-hidden="true" data-number="03"/><small>GESTÃO</small><h3>Cada pessoa vê<br/>o que precisa.</h3><p>A direção define o que cada perfil pode ver, cadastrar, editar e excluir.</p><ul><li>Permissões por área e por ação</li><li>Contas a pagar, a receber e parcelas</li><li>Relatórios por período</li><li>Resumo semanal por e-mail, se você ativar</li></ul></div><FlowDemo kind="acessos"/></div></article>
    </section>

    <section className="versions-section n-wrap" id="comecar"><div className="versions-copy" data-reveal="left"><span className="mono-label dark-label">COMO COMEÇAR</span><h2>Do cadastro<br/>à primeira consulta.</h2><p>O DOCCLIN está em fase piloto. Por isso, cada clínica é liberada pela nossa equipe.</p></div><ol className="version-stack">{steps.map((step,i)=><li className={i===0?"active-version":""} key={step.title} data-reveal="right"><span>{step.label}</span><h3>{step.title}</h3><p>{step.text}</p></li>)}</ol></section>

    <section className="site-pricing" id="planos"><div className="n-wrap"><div className="site-pricing-head" data-reveal="up"><span className="mono-label">PLANOS</span><h2>As mesmas áreas.<br/>O tamanho da sua clínica.</h2><p>{pricesNotice}</p></div><div className="site-pricing-grid">{plans.map(p=><article key={p.id} data-reveal="scale" className={p.id==="pro"?"featured-plan":""}><header><h3>{p.name}</h3><p>{p.description}</p></header><div className="plan-price"><b>{p.price.replace("/mês","")}</b><span>/mês</span></div><ul>{p.limits.map(x=><li key={x}><i aria-hidden="true">✓</i>{x}</li>)}</ul><a href={`mailto:${company.email}?subject=${encodeURIComponent(`DOCCLIN: plano ${p.name}`)}`}>Falar sobre o {p.name}<span aria-hidden="true">↗</span></a></article>)}</div><p className="site-pricing-terms"><Link href="/termos#pagamentos">Pagamento, cancelamento e reembolso</Link></p></div></section>

    <section className="final-cta" id="contato"><div className="cta-glow"/><div className="n-wrap" data-reveal="up"><span className="mono-label">PRÓXIMO PASSO</span><h2>Traga a rotina da clínica<br/>para um só lugar.</h2><p>Crie sua conta e aguarde a liberação por e-mail. Se preferir, fale antes com a nossa equipe.</p><div><Link className="n-pill white-pill" href="/cadastro">Criar conta <span aria-hidden="true">↗</span></Link><a href={`mailto:${company.email}`}>{company.email}</a></div></div></section>
    <SiteFooter/>
  </div>;
}
