import Link from "next/link";
import LegalPage from "../components/LegalPage";
import { company } from "../../lib/company";

export const metadata = { title: "Seus dados e exclusão" };

export default function Page() {
  const mail = (subject: string) => `mailto:${company.email}?subject=${encodeURIComponent(subject)}`;
  return <LegalPage title="Seus dados e exclusão" dated={false}>
    <p>Aqui está como acessar, corrigir ou excluir seus dados. O pedido é gratuito.</p>
    <h2>Tenho conta em uma equipe</h2>
    <p>Entre no DOCCLIN e abra <b>Configurações</b>. Em <b>Privacidade e dados</b>, escolha <b>Excluir minha conta</b>. Seu acesso termina na hora, e nome, e-mail, telefone, foto e senha são removidos. Atendimentos e lançamentos que você fez continuam na clínica, que precisa guardá-los.</p>
    <h2>Sou Diretor da clínica</h2>
    <p>No mesmo lugar, você pode pedir uma cópia dos dados ou o encerramento da clínica. Nossa equipe confirma sua identidade e combina a entrega do que a lei manda guardar antes de apagar o restante.</p>
    <h2>Sou paciente</h2>
    <p>Fale com a clínica onde você é atendido. Ela decide sobre o cadastro e o prontuário, que precisam ser guardados por pelo menos 20 anos depois do último registro (Lei 13.787/2018). Se não conseguir resposta, escreva para nós e encaminhamos o pedido.</p>
    <h2>Não consigo entrar ou nunca tive conta</h2>
    <p>Escreva do e-mail que você usou no cadastro. Podemos pedir uma confirmação de identidade, para não entregar seus dados a outra pessoa. Respondemos no prazo da LGPD.</p>
    <p><a className="legal-button" href={mail("Pedido sobre meus dados")}>Escrever para {company.email}</a></p>
    <h2>Resumo semanal por e-mail</h2>
    <p>Use o link <b>Cancelar este e-mail</b> no fim de cada resumo ou desligue a opção em Configurações.</p>
    <p>Saiba mais na <Link href="/privacidade">Política de privacidade</Link>.</p>
  </LegalPage>;
}
