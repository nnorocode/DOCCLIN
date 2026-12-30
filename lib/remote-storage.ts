import type { ModuleId } from './access-control';
import { emptyRemoteCollections, storageModule } from './storage-contract.ts';

export type StateRow = { state_key: string; value: string | null; version: number };
export type StateTransport = {
  load(): Promise<StateRow[]>;
  write(key: string, module: ModuleId, value: string | null, version: number): Promise<StateRow>;
};

// One queue per key preserves event order. Version checks reject stale overwrites
// from another browser instead of silently replacing its work.
export class RemoteStorage {
  private values = new Map<string, string | null>();
  private committed = new Map<string, string | null>();
  private versions = new Map<string, number>();
  private queues = new Map<string, Promise<void>>();
  private failure: Error | null = null;
  private closed = false;
  private transport: StateTransport;
  private onError: (error: Error) => void;
  constructor(transport: StateTransport, onError: (error: Error) => void) { this.transport = transport; this.onError = onError; }
  async hydrate() {
    const rows = await this.transport.load();
    if (this.closed) throw new Error('Sessão de dados encerrada.');
    this.values.clear(); this.committed.clear(); this.versions.clear();
    for (const row of rows) { this.values.set(row.state_key, row.value); this.committed.set(row.state_key,row.value); this.versions.set(row.state_key, row.version); }
  }
  private unsubscribe?: () => void;
  listen(start: () => () => void) {
    if (!this.closed && !this.unsubscribe) this.unsubscribe = start();
  }
  async receive(row: StateRow) {
    const key = row.state_key;
    // A local write must keep its original expected version until it finishes.
    while (!this.closed && row.version > this.version(key)) {
      const pending = this.queues.get(key);
      if (pending) {
        try { await pending; } catch { return false; }
        if (this.queues.get(key) !== pending) continue;
      }
      if (this.closed || row.version <= this.version(key)) return false;
      this.values.set(key, row.value);
      this.committed.set(key, row.value);
      this.versions.set(key, row.version);
      return true;
    }
    return false;
  }
  handles(key: string) { return storageModule(key) !== undefined; }
  getItem(key: string) { return this.values.has(key) ? this.values.get(key) ?? null : emptyRemoteCollections[key] ?? null; }
  version(key: string) { return this.versions.get(key) ?? 0; }
  keys() { return [...this.values.keys()].filter(key => this.values.get(key) !== null); }
  setItem(key: string, value: string | null) {
    if (this.closed) throw new Error('Sessão de dados encerrada.');
    const module = storageModule(key);
    if (!module) throw new Error('Chave de dados não reconhecida.');
    if (this.values.has(key) && this.values.get(key) === value) return;
    this.values.set(key, value);
    const previous = this.queues.get(key) ?? Promise.resolve();
    const pending = previous.then(async () => {
      if (this.closed) return;
      if (this.failure) throw this.failure;
      const saved = await this.transport.write(key, module, value, this.versions.get(key) ?? 0);
      this.committed.set(key,value);
      this.versions.set(key, saved.version);
    });
    this.queues.set(key, pending);
    void pending.catch(cause => {
      if (this.closed || this.failure) return;
      if (cause instanceof Error && (key === "gest-document-records" || cause.message.startsWith("Limite de ") || cause.message.includes("Seu perfil não permite"))) {
        // Discard this optimistic write and any dependent writes on this key.
        if (this.queues.get(key) !== pending) return;
        this.queues.delete(key);
        if (!this.committed.has(key)) this.values.delete(key);
        else this.values.set(key,this.committed.get(key) ?? null);
        if (typeof window !== "undefined") window.dispatchEvent(new Event("gest-data-refreshed"));
        this.onError(cause);
        return;
      }
      this.failure = cause instanceof Error ? cause : new Error('Não foi possível salvar no banco.');
      this.onError(this.failure);
    });
  }
  async flush() { await Promise.all([...this.queues.values()]); if (this.failure) throw this.failure; }
  async refresh() { await this.flush(); await this.hydrate(); }
  close() { this.closed = true; this.unsubscribe?.(); this.values.clear(); this.committed.clear(); this.versions.clear(); }
}
