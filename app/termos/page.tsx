import Link from "next/link";
import LegalPage from "../components/LegalPage";
import { company } from "../../lib/company";

export const metadata = { title: "Termos de uso" };

export default function Page() {
  return <LegalPage title="Termos de uso">
    <p>Estes termos valem para quem cria uma conta ou usa o DOCCLIN, sistema de gestão para clínicas desenvolvido pela {company.legalName || company.name}{company.taxId && `, CNPJ ${company.taxId}`}{company.address && `, ${company.address}`}. Ao criar a conta ou aceitar um convite, você concorda com eles e com a <Link href="/privacidade">Política de privacidade</Link>.</p>

    <h2>Fase piloto</h2>
    <p>O DOCCLIN está em fase piloto. Cada clínica é liberada pela nossa equipe, e algumas funções ainda podem mudar ou ficar indisponíveis. Mantenha uma cópia do que for essencial para a sua clínica durante essa fase.</p>

    <h2>Sua conta</h2>
    <ul>
      <li>Você precisa ter 18 anos ou mais e informar dados verdadeiros.</li>
      <li>O acesso é pessoal. Não compartilhe a senha: convide cada pessoa da equipe com o e-mail dela.</li>
      <li>O Diretor da clínica escolhe quem entra e o que cada pessoa pode fazer.</li>
      <li>Avise a nossa equipe se suspeitar de acesso indevido.</li>
    </ul>

    <h2>Responsabilidades da clínica</h2>
    <ul>
      <li>Ter base legal para cadastrar pacientes e enviar mensagens a eles. Para menores, ter a autorização do responsável legal.</li>
      <li>Conferir as informações do prontuário e respeitar as regras do conselho profissional.</li>
      <li>Guardar prontuários e documentos fiscais pelos prazos da lei.</li>
      <li>Atender aos pedidos dos pacientes sobre os dados deles. Ajudamos no que depender do sistema.</li>
    </ul>

    <h2>Nossas responsabilidades</h2>
    <ul>
      <li>Tratar os dados de pacientes apenas para oferecer o sistema, conforme as instruções da clínica e a lei.</li>
      <li>Manter sigilo e medidas de segurança, inclusive com os fornecedores listados na Política de privacidade.</li>
      <li>Avisar a clínica sobre incidentes que envolvam os dados dela.</li>
      <li>Permitir a retirada dos dados antes do encerramento.</li>
    </ul>

    <h2>Uso não permitido</h2>
    <p>Não é permitido acessar dados de outras clínicas, tentar burlar limites ou proteções, enviar arquivos maliciosos, usar o sistema para mensagens não autorizadas ou para qualquer fim ilegal. Podemos suspender o acesso para proteger as pessoas e o sistema, com aviso à clínica sempre que possível.</p>

    <h2>Apoio, não substituição</h2>
    <p>Indicadores, mapas, sugestões e respostas da DOC IA são apoio à gestão. Eles não fazem diagnóstico e não substituem a avaliação do dentista, do contador ou do advogado.</p>

    <h2 id="pagamentos">Pagamento, cancelamento e reembolso</h2>
    <ul>
      <li>O DOCCLIN não faz cobranças pelo site e não pede dados de cartão. Criar a conta não gera cobrança.</li>
      <li>Em uma contratação paga, valor, forma de pagamento, duração e regras de renovação são apresentados antes, e nada é cobrado sem a sua concordância.</li>
      <li>O convite de teste do plano Pro não vira assinatura paga automaticamente.</li>
      <li>Você pode cancelar quando quiser, pelo sistema ou pelo e-mail <a href={`mailto:${company.email}`}>{company.email}</a>.</li>
      <li>Quando o Código de Defesa do Consumidor se aplicar, você pode desistir em até 7 dias da contratação feita à distância e receber de volta tudo o que pagou (art. 49).</li>
      <li>Cobrança indevida ou em duplicidade é devolvida.</li>
    </ul>

    <h2>Encerramento</h2>
    <p>Quem faz parte de uma equipe pode excluir a própria conta em Configurações. O Diretor pode pedir o encerramento da clínica no mesmo lugar. Os detalhes estão em <Link href="/meus-dados">Seus dados e exclusão</Link>.</p>

    <h2>Propriedade</h2>
    <p>O sistema, a marca e o código são da {company.legalName || company.name}. Os dados cadastrados são da clínica e das pessoas a quem eles se referem.</p>

    <h2>Mudanças e lei aplicável</h2>
    <p>Mudanças relevantes são avisadas a quem tem conta, com a nova data no topo. Aplica-se a lei brasileira. Estes termos não limitam direitos que a lei garante a você.</p>
  </LegalPage>;
}
