import Link from "next/link";
import LegalPage, { Table } from "../components/LegalPage";
import { company } from "../../lib/company";

export const metadata = { title: "Política de privacidade" };

export default function Page() {
  const contact = <a href={`mailto:${company.email}`}>{company.email}</a>;
  return <LegalPage title="Política de privacidade">
    <p>Esta política explica quais dados pessoais o DOCCLIN trata, para quê, com quem compartilha e como você exerce seus direitos pela Lei Geral de Proteção de Dados (Lei 13.709/2018, LGPD).</p>

    <h2>Quem é responsável pelos dados</h2>
    <p>O DOCCLIN é desenvolvido pela {company.legalName || company.name}{company.taxId && `, CNPJ ${company.taxId}`}{company.address && `, ${company.address}`}. Nosso papel muda conforme o dado:</p>
    <ul>
      <li><b>Conta e cadastro da clínica:</b> somos a controladora. Decidimos como tratar os dados de quem cria e usa uma conta.</li>
      <li><b>Pacientes e contatos da clínica:</b> a clínica é a controladora, e nós somos a operadora. Tratamos esses dados para a clínica usar o sistema, seguindo as instruções dela.</li>
    </ul>
    <p><b>É paciente de uma clínica?</b> Fale primeiro com ela para acessar, corrigir ou excluir seus dados. Se o pedido chegar a nós, encaminhamos à clínica.</p>

    <h2>Quais dados tratamos e por quê</h2>
    <Table head={["Dados", "Para quê", "Base legal"]} rows={[
      ["Nome, e-mail, telefone e senha de quem tem conta", "Criar a conta, entrar, recuperar a senha e proteger o acesso. A senha é guardada só em forma cifrada.", "Execução de contrato"],
      ["Dados da clínica e respostas opcionais do cadastro", "Liberar o uso, configurar o sistema e entender o perfil da clínica", "Execução de contrato e legítimo interesse"],
      ["Aparelho, navegador, endereço IP e horário das sessões", "Mostrar suas sessões, encerrar acessos e investigar uso indevido", "Legítimo interesse e obrigação legal"],
      ["Registro de alterações feitas no sistema", "Rastrear quem mudou o quê e recuperar informações", "Legítimo interesse"],
      ["Localização no momento de marcar o ponto", "Confirmar o local do registro, quando a clínica usa o Ponto. O navegador pede a sua permissão.", "Definida pela clínica"],
      ["Cadastro, agenda, prontuário, imagens, documentos e pagamentos de pacientes", "Oferecer o sistema à clínica. Inclui dados de saúde, que são sensíveis.", "Definida pela clínica, em geral a tutela da saúde e a obrigação legal"],
      ["Mensagens de WhatsApp da clínica", "Enviar e receber conversas, quando a clínica conecta o número dela", "Definida pela clínica"],
    ]}/>
    <p>Não vendemos dados, não exibimos anúncios e não usamos dados de pacientes para publicidade.</p>

    <h2>Crianças e adolescentes</h2>
    <p>Contas do DOCCLIN são para maiores de 18 anos. A clínica pode atender menores: nesse caso, o cadastro pede o nome do responsável legal e a confirmação de que ele autorizou o uso dos dados. O tratamento deve respeitar sempre o melhor interesse da criança e do adolescente.</p>

    <h2>Inteligência artificial</h2>
    <p>Quando ativada, a DOC IA usa a OpenAI. O assistente de gestão envia números somados da clínica, como receitas e quantidade de consultas, sem nomes de pacientes. A pergunta digitada vira um tema antes do envio, e o texto original não sai do sistema. A secretária virtual envia apenas palavras administrativas conhecidas da mensagem do paciente, junto com os assuntos e as etapas que a clínica configurou. Ao treinar a secretária, o texto que a gestão escreve é enviado: não inclua dados de pacientes nele. Pedimos à OpenAI que não armazene essas respostas. A DOC IA não faz diagnóstico, e as sugestões dela devem ser conferidas por uma pessoa.</p>

    <h2>Com quem compartilhamos</h2>
    <Table head={["Empresa", "O que faz", "Onde"]} rows={[
      ["Supabase", "Banco de dados, login e arquivos", "Banco em São Paulo; suporte e operação podem ocorrer fora do Brasil"],
      ["Render e Cloudflare", "Hospedagem e entrega do site", "Pode ocorrer fora do Brasil"],
      ["Resend", "Envio de e-mails do sistema", "Pode ocorrer fora do Brasil"],
      ["OpenAI", "Respostas da DOC IA, quando ativada", "Pode ocorrer fora do Brasil"],
      ["Meta (WhatsApp)", "Mensagens, quando a clínica conecta o número", "Pode ocorrer fora do Brasil"],
      ["OpenStreetMap", "Mapa e endereço do Ponto. Recebe a localização consultada, sem o nome da pessoa.", "Pode ocorrer fora do Brasil"],
      ["Google, Microsoft e Apple", "Entrada com a conta deles, se você escolher", "Pode ocorrer fora do Brasil"],
    ]}/>
    <p>Quando há transferência internacional, ela se limita ao necessário para o serviço funcionar e segue as regras da LGPD. Também podemos fornecer dados por ordem judicial ou exigência legal.</p>

    <h2>Por quanto tempo guardamos</h2>
    <ul>
      <li><b>Conta:</b> enquanto ela existir. Depois da exclusão, nome, e-mail, telefone e senha são removidos. Os registros que você fez continuam na clínica sem identificar você pelo cadastro.</li>
      <li><b>Prontuário:</b> a clínica deve guardar por pelo menos 20 anos a partir do último registro (Lei 13.787/2018). Por isso, pacientes já atendidos não são apagados com um clique.</li>
      <li><b>Dados financeiros:</b> pelo prazo exigido pelas leis fiscais e civis aplicáveis à clínica.</li>
      <li><b>Encerramento da clínica:</b> antes de apagar, combinamos com o Diretor a entrega de uma cópia dos dados que ele precisa guardar.</li>
    </ul>

    <h2>Como protegemos</h2>
    <p>Usamos conexão cifrada, armazenamento cifrado, senhas protegidas, permissões por perfil conferidas no banco de dados, separação entre clínicas, arquivos privados e registro de alterações. Nenhum sistema é totalmente livre de riscos. Se houver um incidente que possa causar risco ou dano relevante, avisaremos as clínicas ou os titulares afetados e a Autoridade Nacional de Proteção de Dados (ANPD), conforme o nosso papel e os prazos da regulamentação.</p>

    <h2>Seus direitos</h2>
    <p>Você pode pedir confirmação do tratamento, acesso, correção, cópia, portabilidade, anonimização, bloqueio ou exclusão dos dados, saber com quem foram compartilhados, retirar um consentimento e se opor a um tratamento irregular. Veja como em <Link href="/meus-dados">Seus dados e exclusão</Link>. Você também pode reclamar à <a href="https://www.gov.br/anpd/" target="_blank" rel="noreferrer">ANPD</a>.</p>

    <h2>Contato sobre privacidade</h2>
    <p>{company.dataOfficer && <>Encarregado: {company.dataOfficer}. </>}Escreva para {contact}.</p>

    <h2>Mudanças nesta política</h2>
    <p>Se mudarmos algo relevante, atualizamos a data no topo e avisamos quem tem conta.</p>
  </LegalPage>;
}
