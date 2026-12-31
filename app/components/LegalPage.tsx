import Link from "next/link";
import { legalDate } from "../../lib/company";
import SiteFooter, { Brand } from "./SiteFooter";

export default function LegalPage({ title, dated = true, children }: { title: string; dated?: boolean; children: React.ReactNode }) {
  return <div className="landing legal-page">
    <a className="skip-link" href="#conteudo">Ir para o conteúdo</a>
    <header className="n-header n-wrap"><Brand/><nav aria-label="Privacidade e termos"><Link href="/privacidade">Privacidade</Link><Link href="/termos">Termos</Link><Link href="/cookies">Cookies</Link><Link href="/meus-dados">Seus dados</Link></nav><div><Link href="/entrar">Entrar</Link></div></header>
    <main className="legal-body" id="conteudo" tabIndex={-1}>
      <h1>{title}</h1>
      {dated && <p className="legal-date">Versão em vigor desde {legalDate}.</p>}
      {children}
    </main>
    <SiteFooter/>
  </div>;
}

export function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return <div className="legal-table" role="region" aria-label={head.join(", ")} tabIndex={0}><table><thead><tr>{head.map(cell => <th key={cell} scope="col">{cell}</th>)}</tr></thead><tbody>{rows.map(row => <tr key={row[0]}>{row.map((cell, index) => index ? <td key={index}>{cell}</td> : <th key={index} scope="row">{cell}</th>)}</tr>)}</tbody></table></div>;
}
