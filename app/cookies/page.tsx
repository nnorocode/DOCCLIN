import Link from "next/link";
import LegalPage, { Table } from "../components/LegalPage";

export const metadata = { title: "Cookies" };

export default function Page() {
  return <LegalPage title="Cookies e armazenamento no navegador">
    <p>O DOCCLIN guarda no seu navegador apenas o necessário para funcionar. Não usamos cookies de publicidade, de redes sociais ou de medição de audiência. Por isso, não há opções para ligar ou desligar.</p>
    <Table head={["O que fica guardado", "Para quê", "Até quando"]} rows={[
      ["Sessão de acesso", "Manter você conectado com segurança", "Até sair. Sem “Manter conectado”, até fechar o navegador"],
      ["Escolha de “Manter conectado”", "Lembrar a opção feita no login", "Até você limpar o navegador"],
      ["Entrada com Google, Microsoft ou Apple", "Concluir o acesso quando você volta do provedor", "Até concluir ou fechar a aba"],
      ["Preferências de aparência", "Lembrar tema, cores, tamanho e organização das telas", "Até você mudar ou limpar o navegador"],
      ["Avisos e tutoriais já vistos", "Não mostrar de novo", "Até você limpar o navegador"],
      ["Rascunhos", "Não perder o que ainda não foi salvo", "Até salvar, descartar ou limpar o navegador"],
    ]}/>
    <h2>Serviços de terceiros</h2>
    <ul>
      <li><b>Meta (WhatsApp):</b> só é carregado quando a gestão da clínica abre a conexão do número. A Meta pode usar cookies próprios nessa janela.</li>
      <li><b>Google, Microsoft e Apple:</b> usam cookies nas páginas deles, se você escolher entrar por lá.</li>
      <li><b>Cloudflare:</b> protege o site e pode usar um cookie técnico para diferenciar pessoas de robôs.</li>
    </ul>
    <h2>Como apagar</h2>
    <p>Saia da conta e limpe os dados do site nas configurações do navegador. Você precisará entrar de novo. Mais detalhes na <Link href="/privacidade">Política de privacidade</Link>.</p>
  </LegalPage>;
}
