import LegalPage from "../components/LegalPage";
import CancelDigest from "./CancelDigest";

export const metadata = { title: "Cancelar resumo semanal", robots: { index: false }, referrer: "no-referrer" as const };

export default function Page() {
  return <LegalPage title="Cancelar resumo semanal" dated={false}><CancelDigest/></LegalPage>;
}
