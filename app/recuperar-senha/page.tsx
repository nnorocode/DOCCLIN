import AccessLab from "../laboratorio/acesso/AccessLab";
import "../inicio/module-design-system.css";
import "../laboratorio/acesso/acesso.css";

export const metadata = { title: "Recuperar senha" };

export default function Page() {
  return <AccessLab screen="recuperar-senha" />;
}
