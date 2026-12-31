import Link from "next/link";
import { company } from "../../lib/company";

export function Brand() { return <Link className="n-brand" href="/" aria-label="DOCCLIN, página inicial"><span aria-hidden="true">D</span><b>DOCCLIN</b></Link>; }

export default function SiteFooter() {
  const details = [company.legalName, company.taxId && `CNPJ ${company.taxId}`, company.address].filter(Boolean).join(" · ");
  return <footer className="n-footer n-wrap" id="rodape">
    <div className="footer-brand"><Brand/><p>Gestão para clínicas<br/>odontológicas.</p></div>
    <nav className="footer-column" aria-label="DOCCLIN"><b>DOCCLIN</b><Link href="/#produto">Produto</Link><Link href="/#comecar">Como começar</Link><Link href="/#planos">Planos</Link><Link href="/entrar">Entrar</Link></nav>
    <nav className="footer-column" aria-label="Privacidade e termos"><b>Privacidade e termos</b><Link href="/privacidade">Política de privacidade</Link><Link href="/termos">Termos de uso</Link><Link href="/cookies">Cookies</Link><Link href="/meus-dados">Seus dados e exclusão</Link><Link href="/termos#pagamentos">Cancelamento e reembolso</Link></nav>
    <div className="footer-column footer-company"><b>Desenvolvido por</b><a href="https://nnorocode.github.io/norocode/" target="_blank" rel="noreferrer">Noro Code <i aria-hidden="true">↗</i></a><a href={`mailto:${company.email}`}>{company.email}</a><a href="https://instagram.com/nnorocode" target="_blank" rel="noreferrer">Instagram @nnorocode <i aria-hidden="true">↗</i></a><a href="https://www.tiktok.com/@nnorocode" target="_blank" rel="noreferrer">TikTok @nnorocode <i aria-hidden="true">↗</i></a></div>
    <div className="footer-bottom"><span>© 2026 DOCCLIN</span>{details ? <span>{details}</span> : <span>Um produto Noro Code.</span>}</div>
  </footer>;
}
