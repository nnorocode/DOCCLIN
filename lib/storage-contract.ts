import { moduleForView, type ModuleId } from './access-control.ts';

// Operational data keeps the exact shapes consumed by the approved UI.
// Unmapped keys are browser preferences or transient drafts, never business data.
export function storageModule(key: string): ModuleId | undefined {
  if (key.startsWith('state:')) return moduleForView(key.split(':')[1]);
  const rules: Array<[RegExp, ModuleId]> = [
    [/^gest-client|^gest-clients$/, 'clients'],
    [/^gest-agenda/, 'agenda'],
    [/^gest-catalog|^gest-priced-catalog|^gest-lab-anatomy-material-links$/, 'catalog'],
    [/^gest-stock/, 'inventory'],
    [/^gest-document/, 'documents'],
    [/^gest-maintenance/, 'maintenance'],
    [/^gest-contact-journeys$/, 'crm'],
    [/^gest-automatic-campaigns$/, 'support'],
    [/^gest-purchase-watchlist$/, 'purchases'],
    [/^gest-time-clock$/, 'time_clock'],
    [/^gest-business-settings$/, 'settings'],
    [/^clinical-letterhead:|^clinical-recipe-/, 'clinical'],
  ];
  const found = rules.find(([pattern]) => pattern.test(key));
  if (found) return found[1];
  if (key.startsWith('gest-record-documents-')) return moduleForView(key.slice('gest-record-documents-'.length).split('-')[0]);
  return undefined;
}

export const emptyRemoteCollections: Record<string, string> = {
  'gest-clients': '[]', 'gest-agenda-events': '[]', 'gest-catalog-records': '[]',
  'gest-stock-records': '[]', 'gest-document-records': '[]', 'gest-priced-catalog': '[]',
};
