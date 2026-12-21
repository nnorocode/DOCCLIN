# DOCCLIN · Handoff de telas para design

Base revisada em `58c0578` na homologação. A lista separa os módulos que compartilham uma estrutura genérica dos fluxos recentes que merecem estados próprios. É um inventário de interface e uma proposta de design. Não representa uma nova homologação das regras de cada módulo.

## Convenções de entrega

Usar a Agenda e Pacientes como referência para cabeçalho, busca, botões, espaçamento, foco, cards e seletores. Reutilizar Geist, ícones, cores e tokens do projeto. Entregar desktop, celular, temas claro e escuro, estado vazio, carregamento, erro e sucesso. Exibir ações conforme a permissão. Confirmar operações críticas dentro do sistema. Usar apenas dados fictícios nos protótipos.

## Seis telas com estrutura compartilhada

Em `app/inicio/page.tsx`, procurar `modules` e `EnhancedModuleView`. Os módulos abaixo já têm funcionalidades e podem ter formulários específicos. A prioridade é personalizar a navegação, a listagem e o detalhe sem perder os fluxos existentes.

### 1. Ordens de Serviço · Operação

- **Objetivo** — permitir que o responsável acompanhe execução, materiais e recebimento de uma ordem no mesmo lugar.
- **Layout** — lista com status, prazo, paciente, responsável e total. Ao abrir, mostrar resumo da ordem e seções de serviços, materiais e parcelas.
- **Ações e estados** — criar, editar, concluir e consultar. Antes da conclusão, mostrar o que será baixado do estoque e gerado no financeiro. Sinalizar falta de estoque ou erro de gravação.
- **Aceite** — diferenciar ordem concluída de parcela recebida. Estornar uma parcela não pode sugerir devolução de material.

### 2. Estoque · Operação

- **Objetivo** — localizar material em falta, com validade próxima ou com movimentação a conferir.
- **Layout** — filtros de saldo e validade, lista com unidade, saldo, mínimo e vencimento. No detalhe, destacar histórico com data, origem e responsável.
- **Ações e estados** — entrada, saída, ajuste e alertas. Mostrar saldo anterior e previsto antes de confirmar.
- **Aceite** — uma saída vinculada a uma OS deve ser identificável. Diferenciar saldo zerado de quantidade ainda não cadastrada.

### 3. Catálogo · Comercial

- **Objetivo** — encontrar produtos e serviços e revisar o preço usado em atendimentos.
- **Layout** — separar produto e serviço com filtros, mostrar categoria, preço, situação e comissão quando aplicável. Abrir detalhe com valores e vínculos.
- **Ações e estados** — cadastrar ou editar conforme o tipo. Indicar campos obrigatórios, preços ausentes e limite do plano atingido.
- **Aceite** — deixar explícita a diferença entre preço, custo e comissão. Identificar a origem dos valores usados em consulta, odontograma e ROC.

### 4. Propostas · Comercial

- **Objetivo** — acompanhar o orçamento do paciente até a decisão.
- **Layout** — filtros por situação, paciente e validade. No detalhe, mostrar itens, quantidades, descontos, condições e total.
- **Ações e estados** — criar, revisar e exibir o próximo passo conforme o status. Prever rascunho, aprovação, vencimento e conversão.
- **Aceite** — a conversão deve indicar a venda vinculada e evitar repetição. Validar com engenharia quais transições já estão implementadas.

### 5. Vendas · Comercial

- **Objetivo** — conferir o que foi vendido e o que falta receber.
- **Layout** — lista com paciente, data, origem, total e saldo. Detalhe com itens, parcelas, comprovantes e situação financeira.
- **Ações e estados** — registrar, revisar e consultar vínculo financeiro. Prever pagamento parcial, quitação e estorno.
- **Aceite** — diferenciar data de venda, vencimento e pagamento. Mostrar quando a integração financeira estiver desativada.

### 6. Fornecedores · Operação

- **Objetivo** — localizar parceiros, contatos e condições da última compra.
- **Layout** — busca por nome e filtros por categoria. Detalhe com identificação, contatos, condições e compras vinculadas.
- **Ações e estados** — cadastrar, editar e confirmar exclusão. Prever ausência de histórico e bloqueio por vínculo.
- **Aceite** — contatos devem ser legíveis no celular. Cancelar a exclusão deve preservar o cadastro e a posição na lista.

## Fluxos recentes de conta e acesso

Esses estados já aparecem no produto. Podem ser desenhados como variantes das telas de autenticação, sem criar rotas adicionais. Referências em `app/laboratorio/acesso/AccessLab.tsx`, `app/inicio/AccessControl.tsx` e `app/inicio/page.tsx`.

### 7. Convite para a equipe

- **Entrada** — link do e-mail. Mostrar clínica, perfil e e-mail convidado. Para uma conta nova, pedir senha e confirmação. Para uma conta existente, mostrar apenas o aceite.
- **Ação** — Aceitar convite. Exibir processamento, sucesso e entrada na clínica. Se o convite expirou, a sessão é incompatível ou o limite foi atingido, orientar sobre o próximo passo.
- **Aceite** — não criar acesso antes do aceite nem obrigar uma conta existente a trocar a senha.

### 8. Link indisponível

- **Entrada** — link inválido, vencido ou já usado. O texto atual de recuperação pode induzir a pessoa convidada a redefinir a senha.
- **Ação** — em recuperação, solicitar outro link. Em convite, solicitar reenvio ao administrador. Manter opção de voltar ao login.
- **Aceite** — textos e botões específicos por fluxo, sem mostrar tokens.

### 9. Clínica indisponível ou acesso removido

- **Entrada** — após login ou perda do vínculo durante uma sessão. Hoje usa a tela simples de acesso ao empreendimento.
- **Layout e ação** — explicar separadamente vínculo removido, ausência de vínculo, aprovação pendente, suspensão e período encerrado. Oferecer troca de conta ou retorno ao login. Orientar contato com o responsável adequado.
- **Aceite** — após recarregar, preservar a explicação e manter dados da clínica ocultos.

### 10. Módulo restrito e conta sem permissões

- **Entrada** — usuário ativo perde um módulo ou todos com a aba aberta. Hoje aparece o mesmo aviso de acesso restrito.
- **Layout e ação** — com outros módulos liberados, indicar uma área disponível. Sem módulos, explicar que o administrador precisa liberar o acesso. Manter ajuda e saída da conta.
- **Aceite** — quando os menus voltarem, retirar a orientação desatualizada ou oferecer um botão para reabrir a área. Nunca restaurar dados sensíveis antes da validação.

## Outros pontos de revisão

- **Página pública e planos** — `app/page.tsx` exibe Standard, Plus, Pro e Consultoria. A área interna trabalha com Essencial, Standard e Pro. Alinhar nomes, limites e preços antes de publicar uma oferta. Não adicionar checkout ou compra de extras nesta etapa.
- **Componentes recentes** — revisar WhatsApp da clínica, Conversas, campanhas, indicadores de limites e avisos de consumo no contexto das telas existentes. Preservar o modo de teste, a distinção entre simulação e envio real e os avisos de 80%, 90% e 100%.
- **Escopo** — Relatórios, Tarefas, Projetos, Mensagens, CRM, Compras, Precificação e Documentos têm renderização própria, mesmo quando passam por um componente chamado `Placeholder`. Login, cadastro e recuperação de senha também já têm layout próprio.
