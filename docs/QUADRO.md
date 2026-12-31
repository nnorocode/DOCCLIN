# Quadro de tarefas

Estados: `livre`, `fazendo`, `em revisão`, `pronto`. Atualize a sua linha no mesmo PR da mudança.
"Provado" indica teste que falhava antes da correção. "Leitura" indica achado no código, ainda sem teste.

## Achados

| # | Achado | Evidência | Faz | Revisa | Estado | Arquivos |
|---|---|---|---|---|---|---|
| 1 | Dentista com permissões padrão não finaliza consulta com data de retorno ou material: "Seu perfil não permite esta alteração." | Provado | Claude | Codex | em revisão | `supabase/migrations/20261231010000_*`, `tests/cross-screen-clinical.test.mjs` |
| 2 | Recepcionista com Financeiro liberado não dá baixa em parcela de consulta | Provado | Claude | Codex | em revisão | os mesmos do 1 |
| 3 | Agenda aceita dois atendimentos do mesmo dentista no mesmo horário, sem aviso. Regra confirmada pela Carol em 30/12/2026: avisar e permitir encaixe. Vale sobre o manual, que pede um único atendimento | Provado no PR 2 | Claude | Codex | em revisão (PR 2) | `app/laboratorio/page.tsx`, `lib/agenda-conflicts.ts` |
| 4 | Paciente homônimo não é vinculado pela Agenda, e o atendimento não abre: o formulário guarda só o nome | Provado no PR 4; leitura (`saveEvent`, `patientIdForName`) | Claude | Codex | em revisão (PR 4) | `app/laboratorio/page.tsx`, `lib/patient-identity.ts` |
| 5 | Formulário da Agenda oferece nomes de exemplo em clínica real: pacientes Ana Carolina, Bruno Lima e Camila Souza; responsáveis Marina Costa, Lucas Ferreira e Paulo Lima | Provado no PR 4; leitura (`EventCardPreview`) | Claude | Codex | em revisão (PR 4) | `app/laboratorio/page.tsx` |
| 6 | Visão semanal da Agenda mostra só segunda a sexta. Sábado aparece em Dia e Mês | Provado no PR 4; leitura (`agendaWeek`) | Claude | Codex | em revisão (PR 4) | `app/laboratorio/page.tsx` |
| 7 | Quem tem Tarefas, mas não Mensagens ou CRM, não consegue concluir a tarefa de retorno da DOC IA: "Seu perfil não permite esta alteração." | Provado | Claude | Codex | em revisão | `supabase/migrations/20261231020000_*`, `tests/cross-screen-manual.test.mjs` |
| 8 | O banco não bloqueia horário ocupado. Com o encaixe permitido, não deve bloquear. A gravação sobre uma Agenda desatualizada continua recusada | Testado no banco | Claude | Codex | pronto, sem mudança | nenhum |
| 9 | Consulta com serviço do catálogo, mas sem "Adicionar à comanda", finaliza com R$ 0 e nada entra no Financeiro, sem aviso. Agora a confirmação avisa | Provado na tela | Claude | Codex | em revisão | `app/inicio/ClinicalWorkspace.tsx`, `tests/telas/consulta.test.mjs` |
| 10 | Total gasto e histórico do paciente somavam pacientes de mesmo nome | Provado | Claude | Codex | em revisão | `lib/patient-summary.ts`, `app/inicio/ClientsExperience.tsx`, `app/inicio/PatientHistory.tsx` |
| 11 | Cartão do paciente mostrava um retorno fixo, "18 set, 10:00", em clínica real | Leitura e tela | Claude | Codex | em revisão | `app/inicio/ClientsExperience.tsx` |
| 12 | Depois de um conflito de gravação, tudo o que a pessoa salvava em seguida se perdia sem aviso, até recarregar | Provado | Claude | Codex | em revisão | `lib/remote-storage.ts`, `lib/supabase/storage.ts` |
| 13 | Quem entra na conta antes de aceitar o convite Pro fica sem poder aceitar: o login cria a clínica pendente e o aceite recusa quem já é Diretor | Provado (revisão do PR 6) | Codex | Claude | livre | `supabase/migrations/20261231030000_pilot_access.sql` |
| 14 | Um clique no X cancelava a parcela na hora, sem confirmação, e a tela não oferece como desfazer. Estorno também saía sem confirmação. Agora os dois pedem confirmação | Provado na tela | Claude | Codex | em revisão | `app/inicio/FinanceExperience.tsx`, `tests/telas/comercial.test.mjs` |

## Manual do sistema comparado com o código

O manual do Codex descreve a revisão c54be41. É referência do comportamento esperado, não prova de que funciona.

| Regra do manual | Situação |
|---|---|
| Uma vaga, um atendimento | Substituída pela decisão da Carol: avisar e permitir encaixe (achado 3) |
| Retorno concluído por recepcionista atualiza Mensagens e CRM uma vez | Falhava para quem só tem Tarefas: achado 7 |
| Gravação simultânea não apaga o trabalho do outro | Testado no banco |
| Acesso revogado e novo convite sem permissões antigas | Testado no banco |
| Venda em três parcelas, com baixa, conciliação e estorno | Testado no banco |
| Ordem de serviço sem saldo e disputa pelo último item | Testado no banco, uma depois da outra |
| Limite de pacientes do plano Pro | Testado no banco |
| Solicitação de acesso, painel Noro Code e convite Pro de dois meses | Não existe no código; Codex. O plano não pode vir de dados enviados pelo navegador |
| Repositório privado | Diverge: o GitHub mostra o repositório como público |

## Divisão e ordem

Cada um segue a sua lista de cima para baixo. O outro revisa. Revisão pendente vem antes de tarefa nova.

### Codex faz, Claude revisa

| Ordem | Fluxo | Estado |
|---|---|---|
| 0 | Revisar os PRs 1, 3, 2 e 4, nessa ordem | #1 e #3 aprovados na revisão local, #2 e #4 aguardam correções |
| 1 | Solicitação de acesso, convite Pro de dois meses, cadastro, confirmação e expiração | fazendo (#6 banco, faltam interface e envio) |
| 2 | Painel interno da Noro Code | livre |
| 3 | Equipe, Ponto, Configurações e notificações | testes locais #7, falta interface |
| 4 | Mensagens, CRM e DOC IA, sem envio real | #7 simulação e correção de vigência, falta interface |
| 5 | Compras, Precificação, Catálogo e Documentos | #7 testes de persistência e filtros, falta interface e arquivos |
| 6 | Conferência no ambiente publicado, depois que a Carol autorizar publicar | aguarda a Carol |

### Claude faz, Codex revisa

| Ordem | Fluxo | Estado |
|---|---|---|
| 1 | Agenda: achados 4, 5 e 6 | em revisão (PR 4) |
| 2 | Agenda, Consulta, Prontuário, Estoque, Financeiro e Tarefas | em revisão, banco e telas |
| 3 | Permissões personalizadas dos quatro perfis | em revisão. Na tela: Recepcionista e Dentista personalizados, remoção de acesso e Administrador sem personalização |
| 4 | Proposta, Venda, Ordem de Serviço, Estoque, Financeiro e Relatórios | em revisão, banco e telas, com baixa, estorno e cancelamento de parcela |
| 5 | Início, busca, Investimentos, Primeiros passos e Loja | livre |

## Pedido de revisão ao Codex (achados 1 e 2)

A migração `20261231010000_workflow_writes_across_modules.sql` não foi aplicada em nenhum ambiente. Confira:

1. A marca `docclin.workflow` só é definida dentro de `finalize_encounter_v1` e `settle_financial_installment`. Procure algum caminho em que um usuário consiga defini-la.
2. As exceções em `guard_member_write` valem só para os destinos de cada fluxo.
3. Uma migração futura que recrie `public.settle_financial_installment` precisa manter a marca, ou alterar `private.settle_financial_installment_base`.
4. Depois de aplicada, repetir no ambiente publicado com um Dentista: finalizar consulta com data de retorno.

## Pedido de revisão ao Codex (achado 7)

A migração `20261231020000_callback_completion_across_modules.sql` não foi aplicada em nenhum ambiente e depende da `20261231010000`. Ela repete `guard_member_write` com o fluxo `callback`. Confira se a marca só libera a conversa ligada à tarefa e o histórico do CRM.
