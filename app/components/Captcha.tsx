"use client";
import { useEffect, useRef } from "react";

type Turnstile = { render(target: HTMLElement, options: Record<string, unknown>): string; reset(id: string): void; remove(id: string): void };
const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
const source = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading: Promise<Turnstile> | undefined;
function load() {
  return loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = source; script.async = true;
    script.onload = () => resolve((window as unknown as { turnstile: Turnstile }).turnstile);
    script.onerror = () => { loading = undefined; script.remove(); reject(new Error("Verificação indisponível")); };
    document.head.appendChild(script);
  });
}
/**
 * Proteção contra robôs (Cloudflare Turnstile), conferida pelo Supabase. Sem a chave pública no ambiente, nada é carregado.
 * Cada código vale para um envio: `take` entrega o atual e já pede outro.
 */
export function useCaptcha() {
  const box = useRef<HTMLDivElement>(null);
  const state = useRef<{ id?: string; api?: Turnstile; token?: string; waiting: Array<(token?: string) => void> }>({ waiting: [] });
  useEffect(() => {
    if (!siteKey || !box.current) return;
    const target = box.current, current = state.current;
    let active = true;
    const answer = (token?: string) => { current.token = token; if (current.waiting.length) current.waiting.splice(0).forEach(done => done(token)); };
    void load().then(api => {
      if (!active) return;
      current.api = api;
      current.id = api.render(target, { sitekey: siteKey, language: "pt-br", appearance: "interaction-only", callback: answer, "expired-callback": () => { current.token = undefined; }, "error-callback": () => answer() });
    }).catch(() => { if (active) answer(); });
    return () => { active = false; if (current.id) current.api?.remove(current.id); current.id = undefined; current.token = undefined; };
  }, []);
  return {
    widget: siteKey ? <div ref={box} /> : null,
    async take(): Promise<string | undefined> {
      if (!siteKey) return undefined;
      const current = state.current;
      const token = current.token ?? await new Promise<string | undefined>(resolve => { current.waiting.push(resolve); setTimeout(resolve, 20000); });
      current.token = undefined;
      if (current.id) current.api?.reset(current.id);
      return token;
    },
  };
}
