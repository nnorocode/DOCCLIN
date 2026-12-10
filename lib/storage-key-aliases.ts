// Preserve persisted backend keys while accepting the updated frontend names.
export function canonicalStorageKey(key: string): string {
  const aliases: Record<string,string> = {
    'gest-crm-leads':'state:CRM:leads', 'gest-crm-stages':'state:CRM:stages',
    'gest-task-stages':'state:Tarefas:stages', 'gest-workflow-tasks':'state:Tarefas:cards',
    'gest-workflow-projects':'state:Projetos:projects',
    'gest-support-contacts':'state:Atendimento:contacts', 'gest-support-messages':'state:Atendimento:messages',
    'gest-support-templates':'state:Atendimento:templates',
    'gest-finance-settings':'state:Financeiro:settings',
    'gest-service-commercial-terms':'state:Catálogo:commercial-terms',
    'gest-pricing-draft':'state:Precificação:draft', 'gest-purchase-quotes':'state:Compras:quotes',
    'gest-banks':'state:Financeiro:banks', 'gest-bank-assignments':'state:Financeiro:bank-assignments',
    'gest-bank-reconciled':'state:Financeiro:bank-reconciled', 'gest-commissions':'state:Financeiro:commissions',
    'gest-task-options':'state:Tarefas:options', 'gest-email-summary':'state:Configurações:email-summary',
    'gest-sales-integration':'state:Configurações:sales-integration',
    'gest-contact-last-interaction':'state:Atendimento:last-interaction',
  };
  if (aliases[key]) return aliases[key];
  if (key.startsWith('gest-module-')) return `state:${key.slice(12)}:records`;
  if (key.startsWith('gest-report-')) return `state:Relatórios:${key.slice(12)}`;
  for (const prefix of ['gest-record-inputs-', 'gest-record-details-']) {
    if (key.startsWith(prefix)) {
      const rest=key.slice(prefix.length), separator=rest.indexOf('-');
      if(separator>0) return `state:${rest.slice(0,separator)}:${prefix.includes('inputs')?'inputs':'detail'}:${rest.slice(separator+1)}`;
    }
  }
  return key;
}
