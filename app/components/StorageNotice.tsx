"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const key = "docclin-storage-notice";
/** Aviso, não pedido de consentimento: o sistema só guarda o necessário e não tem cookies opcionais. */
export default function StorageNotice() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => { try { setOpen(window.localStorage.getItem(key) !== "visto"); } catch { setOpen(true); } }, []);
  if (!open || path.startsWith("/inicio")) return null;
  return <section className="storage-notice" aria-label="Aviso sobre cookies">
    <p>Usamos só o armazenamento necessário para o site funcionar. Sem cookies de publicidade ou de medição.</p>
    <div><button type="button" onClick={() => { setOpen(false); try { window.localStorage.setItem(key, "visto"); } catch { /* Armazenamento indisponível. */ } }}>Entendi</button><Link href="/cookies">Saiba mais</Link></div>
  </section>;
}
