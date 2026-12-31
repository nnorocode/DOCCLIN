import type { AccountProvider } from "../../../lib/supabase/client";

const providers: AccountProvider[] = ["Google", "Microsoft", "Apple"];

function ProviderMark({ provider }: { provider: AccountProvider }) {
  if (provider === "Google") {
    return (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 48 48">
        <path fill="#4285F4" d="M43.61 24.46c0-1.36-.12-2.66-.35-3.92H24v7.42h11a9.4 9.4 0 0 1-4.08 6.17v5h6.6c3.86-3.56 6.09-8.8 6.09-14.67Z" />
        <path fill="#34A853" d="M24 44c5.51 0 10.13-1.82 13.52-4.87l-6.6-5c-1.83 1.23-4.17 1.97-6.92 1.97-5.33 0-9.85-3.6-11.46-8.45H5.73v5.14A20.42 20.42 0 0 0 24 44Z" />
        <path fill="#FBBC05" d="M12.54 27.65a12.3 12.3 0 0 1 0-7.3v-5.14H5.73a20.07 20.07 0 0 0 0 17.58l6.81-5.14Z" />
        <path fill="#EA4335" d="M24 11.9c3 0 5.68 1.03 7.8 3.05l5.84-5.84C34.1 5.83 29.5 4 24 4A20.42 20.42 0 0 0 5.73 15.21l6.81 5.14C14.15 15.5 18.67 11.9 24 11.9Z" />
      </svg>
    );
  }

  if (provider === "Microsoft") {
    return (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">
        <path fill="#f25022" d="M2 2h9v9H2z" />
        <path fill="#7fba00" d="M13 2h9v9h-9z" />
        <path fill="#00a4ef" d="M2 13h9v9H2z" />
        <path fill="#ffb900" d="M13 13h9v9h-9z" />
      </svg>
    );
  }

  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
      <path d="M17.1 12.3c0-2 1-3.5 2.8-4.6-1-1.4-2.5-2.2-4.4-2.3-1.8-.1-3.3 1-4 1-.8 0-2.2-1-3.7-.9-2 .1-3.8 1.2-4.8 2.9-2 3.4-.5 8.5 1.4 11.2.9 1.4 2 2.9 3.5 2.8 1.4 0 2-.9 3.8-.9 1.7 0 2.3.9 3.8.9s2.5-1.4 3.4-2.7c1-1.5 1.4-2.9 1.4-3-.1 0-3.2-1.2-3.2-4.4ZM14.4 3.7c.8-1 1.4-2.3 1.2-3.7-1.2.1-2.7.9-3.6 1.9-.8.9-1.5 2.3-1.3 3.6 1.4.1 2.8-.7 3.7-1.8Z" />
    </svg>
  );
}

export default function AccountProviders({ onChoose, disabled }: { onChoose: (provider: AccountProvider) => void; disabled?: boolean }) {
  return (
    <section className="access-lab-providers" aria-label="Acesso com outra conta">
      <p>Ou continue com</p>
      <div>
        {providers.map((provider) => (
          <button
            key={provider}
            type="button"
            aria-label={`Continuar com ${provider}${provider === "Microsoft" ? " (Outlook ou Hotmail)" : ""}`}
            title={provider === "Microsoft" ? "Microsoft · Outlook ou Hotmail" : undefined}
            disabled={disabled}
            onClick={() => onChoose(provider)}
          >
            <ProviderMark provider={provider} />
            <span>{provider}{provider === "Microsoft" && <small>Outlook ou Hotmail</small>}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
