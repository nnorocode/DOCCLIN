import { createClient, type SupabaseClient } from "@supabase/supabase-js";
let client: SupabaseClient | null = null;
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
export const supabaseConfigured = Boolean(url || publicKey);
// Demo is local development only. Missing production configuration fails closed.
export const demoAllowed = process.env.NODE_ENV === "development" && !supabaseConfigured;
let rememberSession = true;
try { if (typeof window !== "undefined") rememberSession = window.localStorage.getItem("gest-auth-remember") !== "false"; } catch { rememberSession = false; }
const authStorage = {
  getItem(key: string) { if (typeof window === "undefined") return null; try { return window.sessionStorage.getItem(key) ?? (rememberSession ? window.localStorage.getItem(key) : null); } catch { return null; } },
  setItem(key: string, value: string) { if (typeof window === "undefined") return; (rememberSession ? window.localStorage : window.sessionStorage).setItem(key,value); },
  removeItem(key: string) { if (typeof window === "undefined") return; try { window.localStorage.removeItem(key); window.sessionStorage.removeItem(key); } catch { /* Storage unavailable. */ } },
};
export function setSessionPersistence(remember: boolean) {
  rememberSession = remember;
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem("gest-auth-remember",String(remember)); if (!remember) window.localStorage.removeItem("gest-supabase-auth"); else window.sessionStorage.removeItem("gest-supabase-auth"); } catch { rememberSession = false; }
}
export function clearLocalAuthSession() { authStorage.removeItem("gest-supabase-auth"); authStorage.removeItem("gest-supabase-auth-code-verifier"); }
export function getSupabase(): SupabaseClient | null {
  if (!supabaseConfigured) {
    if (demoAllowed) return null;
    throw new Error("Configure o acesso seguro antes de utilizar o aplicativo.");
  }
  if (client) return client;
  if (!url || !publicKey) throw new Error("Preencha a URL e a chave pública do Supabase.");
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsed.hostname))) throw new Error("O Supabase deve usar HTTPS.");
  if (!publicKey.startsWith("sb_publishable_")) throw new Error("Use a chave publicável do Supabase. Chaves secretas não podem ser usadas no navegador.");
  client = createClient(url, publicKey, { auth: { persistSession: true, storage: authStorage, autoRefreshToken: true, detectSessionInUrl: true, storageKey: "gest-supabase-auth" } });
  return client;
}

export function authEmailRedirect() {
  const origin = window.location.origin;
  return (origin === "https://docclin-teste.onrender.com" ? "https://docclin.nnorocode.com" : origin) + "/entrar";
}

export type AccountProvider = "Google" | "Microsoft" | "Apple";
const providerIds = { Google: "google", Microsoft: "azure", Apple: "apple" } as const;
/** Abre o provedor. Retorna false quando ele ainda não está ligado no Supabase, para não sair do sistema em uma página de erro. */
export async function signInWithProvider(provider: AccountProvider) {
  const id = providerIds[provider], db = getSupabase()!;
  const response = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: publicKey } });
  if (!response.ok) throw new Error("Configuração indisponível");
  const { external } = await response.json() as { external?: Record<string, boolean> };
  if (external?.[id] !== true) return false;
  const { error } = await db.auth.signInWithOAuth({ provider: id, options: { redirectTo: authEmailRedirect(), scopes: id === "azure" ? "email" : undefined } });
  if (error) throw error;
  return true;
}
