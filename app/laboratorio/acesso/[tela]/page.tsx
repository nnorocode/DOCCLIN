import { notFound } from "next/navigation";
import AccessLab from "../AccessLab";

export default async function AccessLabScreen({ params, searchParams }: {
  params: Promise<{ tela: string }>;
  searchParams: Promise<{ etapa?: string | string[] }>;
}) {
  const { tela } = await params;
  if (tela !== "cadastro" && tela !== "recuperar-senha") notFound();
  const { etapa } = await searchParams;
  return <AccessLab key={tela} screen={tela === "cadastro" && etapa === "clinica" ? "clinica" : tela} />;
}
