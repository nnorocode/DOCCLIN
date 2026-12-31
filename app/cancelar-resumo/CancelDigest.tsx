"use client";
import { useState } from "react";
import { getSupabase } from "../../lib/supabase/client";

// O cancelamento espera um clique: leitores de e-mail abrem os links sozinhos para verificá-los.
export default function CancelDigest() {
  const [state, setState] = useState<"ask" | "busy" | "done" | "invalid" | "failed">("ask");
  async function cancel() {
    const code = new URLSearchParams(window.location.search).get("codigo") ?? "";
    if (!/^[0-9a-f-]{36}$/i.test(code)) return setState("invalid");
    setState("busy");
    try {
      const { data, error } = await getSupabase()!.rpc("cancel_weekly_digest", { code });
      if (error) throw error;
      setState(data ? "done" : "invalid");
    } catch { setState("failed"); }
  }
  return <>
    {state === "done" ? <p role="status">Pronto. Você não vai mais receber o resumo semanal desta clínica. Para voltar a receber, ative a opção em Configurações.</p>
      : <><p>Você deixará de receber o resumo de segunda-feira. Os outros e-mails da sua conta continuam.</p>
        <p><button className="legal-button" type="button" disabled={state === "busy"} onClick={() => void cancel()}>{state === "busy" ? "Cancelando…" : "Cancelar o resumo"}</button></p></>}
    {state === "invalid" && <p role="alert">Este link não é válido. Abra o link do e-mail mais recente ou desligue o resumo em Configurações.</p>}
    {state === "failed" && <p role="alert">Não foi possível cancelar agora. Tente novamente em alguns instantes.</p>}
  </>;
}
