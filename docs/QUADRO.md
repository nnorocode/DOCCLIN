# Quadro de tarefas

Estados: `livre`, `fazendo`, `em revisão`, `pronto`. Atualize a sua linha no mesmo PR da mudança.
"Provado" indica teste que falhava antes da correção. "Leitura" indica achado no código, ainda sem teste.

## Achados

| # | Achado | Evidência | Faz | Revisa | Estado | Arquivos |
|---|---|---|---|---|---|---|
| 1 | Dentista com permissões padrão não finaliza consulta com data de retorno ou material: "Seu perfil não permite esta alteração." | Provado | Claude | Codex | em revisão | `supabase/migrations/20261231010000_*`, `tests/cross-screen-clinical.test.mjs` |
| 2 | Recepcionista com Financeiro liberado não dá baixa em parcela de consulta | Provado | Claude | Codex | em revisão | os mesmos do 1 |
| 3 | Agenda aceita dois atendimentos do mesmo dentista no mesmo horário, sem aviso. O PR 2 avisa e permite encaixe, regra provisória; o manual diz que só um atendimento deve ser aceito. A Carol decide | Provado no PR 2 | Claude | Codex | em revisão (PR 2), regra depende da Carol | `app/laboratorio/page.tsx`, `lib/agenda-conflicts.ts` |
| 4 | Paciente homônimo não é vinculado pela Agenda, e o atendimento não abre: o formulário guarda só o nome | Leitura (`saveEvent`, `patientIdForName`) | Claude | Codex | livre | `app/laboratorio/page.tsx`, `lib/patient-identity.ts` |
| 5 | Formulário da Agenda oferece nomes de exemplo em clínica real: pacientes Ana Carolina, Bruno Lima e Camila Souza; responsáveis Marina Costa, Lucas Ferreira e Paulo Lima | Leitura (`EventCardPreview`) | Claude | Codex | livre | `app/laboratorio/page.tsx` |
| 6 | Visão semanal da Agenda mostra só segunda a sexta. Sábado aparece em Dia e Mês | Leitura (`agendaWeek`) | Claude | Codex | livre | `app/laboratorio/page.tsx` |
| 7 | Quem tem Tarefas, mas não Mensagens ou CRM, não consegue concluir a tarefa de retorno da DOC IA: "Seu perfil não permite esta alteração." | Provado | Claude | Codex | em revisão | `supabase/migrations/20261231020000_*`, `tests/cross-screen-manual.test.mjs` |
| 8 | O banco recusa a gravação feita sobre uma Agenda desatualizada, mas não confere horário ocupado. Se o manual valer, a regra precisa existir também no banco | Leitura (`write_business_state`) | Claude | Codex | livre, depende do 3 | nova migração |

## Manual do sistema comparado com o código

O manual do Codex descreve a revisão c54be41. É referência do comportamento esperado, não prova de que funciona.

| Regra do manual | Situação |
|---|---|
| Uma vaga, um atendimento | Diverge: achados 3 e 8 |
| Retorno concluído por recepcionista atualiza Mensagens e CRM uma vez | Falhava para quem só tem Tarefas: achado 7 |
| Gravação simultânea não apaga o trabalho do outro | Testado no banco |
| Acesso revogado e novo convite sem permissões antigas | Testado no banco |
| Venda em três parcelas, com baixa, conciliação e estorno | Testado no banco |
| Ordem de serviço sem saldo e disputa pelo último item | Testado no banco, uma depois da outra |
| Limite de pacientes do plano Pro | Testado no banco |
| Solicitação de acesso, painel Noro Code e convite Pro de dois meses | Não existe no código; Codex. O plano não pode vir de dados enviados pelo navegador |
| Repositório privado | Diverge: o GitHub mostra o repositório como público |

## Fluxos da matriz de homologação

| Fluxo | Faz | Revisa | Estado |
|---|---|---|---|
| Agenda, Consulta, Prontuário, Estoque, Financeiro e Tarefas | Claude | Codex | banco coberto; falta a interface |
| Proposta, Venda, Ordem de Serviço, Estoque, Financeiro e Relatórios | Claude | Codex | banco coberto; falta a interface |
| Permissões dos quatro perfis, revogação e separação entre clínicas | Claude | Codex | padrão coberto; faltam permissões personalizadas |
| Solicitação, convite Pro, cadastro, confirmação e expiração | Codex | Claude | livre |
| Painel Noro Code | Codex | Claude | livre |
| Mensagens, CRM e DOC IA | Codex | Claude | livre |
| Compras, Precificação, Catálogo e Documentos | Codex | Claude | livre |
| Equipe, Ponto, Configurações e notificações | Codex | Claude | livre |
| Início, busca, Investimentos, Primeiros passos e Loja | Claude | Codex | livre |

## Pedido de revisão ao Codex (achados 1 e 2)

A migração `20261231010000_workflow_writes_across_modules.sql` não foi aplicada em nenhum ambiente. Confira:

1. A marca `docclin.workflow` só é definida dentro de `finalize_encounter_v1` e `settle_financial_installment`. Procure algum caminho em que um usuário consiga defini-la.
2. As exceções em `guard_member_write` valem só para os destinos de cada fluxo.
3. Uma migração futura que recrie `public.settle_financial_installment` precisa manter a marca, ou alterar `private.settle_financial_installment_base`.
4. Depois de aplicada, repetir no ambiente publicado com um Dentista: finalizar consulta com data de retorno.

## Pedido de revisão ao Codex (achado 7)

A migração `20261231020000_callback_completion_across_modules.sql` não foi aplicada em nenhum ambiente e depende da `20261231010000`. Ela repete `guard_member_write` com o fluxo `callback`. Confira se a marca só libera a conversa ligada à tarefa e o histórico do CRM.
