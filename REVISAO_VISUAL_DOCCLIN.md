# Revisão visual do DOCCLIN

## Títulos das quatro telas de acesso

Removido o subtítulo de Login. Os títulos de Login, Cadastro 1, Cadastro 2 e Recuperação usam o mesmo tamanho responsivo, de 30 a 36 px. O revisor conferiu laboratório e pacote portátil em 1440, 1100, 400 e 320 × 850 px. Títulos mediram 36, 33, 30 e 30 px respectivamente, peso 560 e cor #0d172d. Login preserva 24 px entre título e formulário. Recuperação mantém a instrução. Marca centralizada, alinhamentos anteriores preservados e sem transbordamento. Capturas em `/tmp/docclin-titulos-compactos.xnoELw`. O coordenador conferiu as duas versões em 1440 e 400 × 950 px. TypeScript e build passaram.

## Altura e Voltar no Cadastro 2

Base com checkpoint limpo. Cadastro 2 usa duas colunas de prioridades acima de 460 px, opções de pelo menos 60 px e intervalo vertical de 36 px entre os grupos. Até 460 px, as opções mantêm uma coluna com 48 px mínimos. Voltar foi para o canto esquerdo da linha da logo. A logo continua centralizada e os títulos continuam na mesma altura nas duas etapas.

O revisor conferiu laboratório e pacote portátil em 1440, 931, 930, 461, 460, 400 e 320 × 850 px. Cadastro 2 ficou 67 px mais alto em 1440 px e permaneceu mais alto nas outras larguras conferidas. Voltar mantém 34 px de altura e separação mínima observada de 8,23 px da logo, sem sobreposição ou transbordamento. O clique retorna ao Cadastro 1 e a ação Voltar na agenda retorna à confirmação. Capturas em `/tmp/docclin-cadastro-voltar.vKT49G`. Conferência independente do coordenador, TypeScript e build concluídos.

## Logo dentro dos cadastros e arte da recepção

Checkpoint anterior limpo. Logo centralizada dentro do painel branco de cada cadastro. Cadastro 1 usa o título lateral “Seu acesso” e a variante da recepção com ambos os profissionais voltados para o centro da mesa. Cadastro 2, Recuperação e Login preservam as artes aprovadas.

O revisor verificou laboratório e arquivos portáteis no Chrome em 1440, 931 e 400 × 850 px. Logo de 210 × 70,16 px nas duas etapas e títulos alinhados em altura, sem transbordamento. Em 1440 px, os títulos começam em y255,16 px, 24 px abaixo da logo. Em 400 px, começam em y289,16 px, com a linha reservada de Voltar no padrão anterior. Capturas em `/tmp/docclin-logo-cadastro.S9L80p`. O coordenador confirmou as medidas em 1440 e 400 × 950 px, carregamento das artes e a ação Voltar. TypeScript e build passaram.

## Cadastros ilustrados e olhar na recuperação

O checkpoint inicial estava limpo. Cadastro 1 ganhou arte de recepção à esquerda. Cadastro 2 ganhou arte de consultório à direita. O painel ocupa 30% da área dividida, com gap de 12 px, e sai da composição até 930 px para preservar espaço de formulário. Recuperação apresenta os dois personagens olhando para o tablet. A arte do Login permanece a mesma.

O revisor comparou as quatro telas no laboratório e no pacote portátil em 1440, 931, 930 e 400 × 850 px. No amplo, os painéis de arte mediram cerca de 343 px. Os títulos mantiveram o mesmo topo e acompanharam o centro do formulário de cada etapa, com 24 px até o formulário. Em 400 px, os centros dos títulos coincidiram, sem transbordamento. Recuperação preservou os 12 px entre Solicitar link e Voltar ao login. Capturas em `/tmp/docclin-acesso-ilustrado.oHiuIo`.

O coordenador conferiu as versões online local e portátil em 1440, 1024, 930, 400 e 320 px, incluindo carregamento das imagens, respiro dos formulários e navegação Voltar. TypeScript e build passaram.

## Alinhamento dos títulos do cadastro

O revisor comparou o laboratório e o pacote portátil no Chrome em 1440, 581, 580, 400 e 320 px. Os centros e os topos dos títulos coincidiram nas duas etapas de cada largura. Em 1440 px, centro X 720 px e topo Y 243,16 px. Em 400 px, centro X 200 px e topo Y 289,16 px. Voltar ficou no canto esquerdo, na linha do título em telas amplas e na linha superior em telas até 580 px. Os formulários preservaram 24 px de respiro. O coordenador repetiu as medidas e confirmou o retorno ao Cadastro 1 nas duas versões. Capturas em `/tmp/docclin-cadastro-alinhado.CfBQTh`. TypeScript e build passaram.

## Cadastro sem subtítulos

O revisor comparou Cadastro 1 e Cadastro 2 no laboratório e no pacote portátil em 1440 × 850 e 400 × 850 px. As duas frases saíram, com 24 px entre o título e o primeiro rótulo, sem transbordamento. Cadastro 2 rejeitou nome da clínica vazio ou só com espaços e avançou com um nome fictício. Capturas em `/tmp/docclin-cadastro-limpo.ID4EqV`. O coordenador repetiu as medidas em 1440 × 950 e 400 × 950 px. TypeScript, build e verificação do diff concluídos.

## Pacote portátil das quatro telas de acesso — 14/12/2026

O export em `~/Downloads/DOCCLIN-Acesso` reutiliza componentes, tokens, imagens e fonte local. A navegação funciona entre os arquivos, e o atalho superior esquerdo leva ao Login no lugar do índice do laboratório. O checkpoint inicial da aplicação estava limpo.

O revisor visual comparou as quatro telas do export, via arquivo local, com as rotas aprovadas do laboratório no Chrome em 1440 × 850 e 400 × 850 px. Conferiu imagens, fonte Geist, campos de 48 px, gap de 24 px, cartões de 1180 px em Login e Recuperação e 840 px nos cadastros no desktop. Em 400 px, cartões de 368 px, sem transbordamento da página e com rolagem já existente na faixa de navegação. Conferiu o seletor aberto no Cadastro 2 e o link Voltar ao login a 12 px abaixo de Solicitar link. Capturas em `/tmp/docclin-export-visual.YLHAQ3`.

O coordenador abriu os quatro arquivos em contexto offline e comparou as medidas do formulário com as do laboratório em 1440 × 1000 e 400 × 1000 px. Exercitou login e provedores simulados, exibição da senha, validação e retorno entre cadastros, listas da clínica, configuração de agenda e redefinição de senha. Autenticação, e-mail e armazenamento real dependem do app de destino. O export fica fora do checkpoint do código da aplicação.

## Ilustração com tablet — Recuperar senha

Checkpoint anterior limpo. A pedido do usuário, a cena do envelope foi substituída por uma ilustração da dupla no balcão, com o ícone de redefinição no tablet. O revisor conferiu a nova arte, o HTTP 200 e o uso exclusivo do arquivo nessa rota. O coordenador verificou o painel na aba lateral em 1670 × 1206 px. A imagem de 1080 × 1080 px ocupou 519,52 × 519,52 px, com os rostos e o símbolo visíveis. A prévia ficou aberta.

## Nova cena de recuperação por e-mail

Depois das variantes com a porta, o usuário pediu uma cena nova. Recuperar senha carrega `recuperacao-email.jpg`, com a dupla na sala de espera e o envelope ao centro. O revisor conferiu o arquivo, a resposta HTTP 200 e a seleção exclusiva da imagem nessa rota. O coordenador verificou o painel no navegador em 1670 × 1206 px, com o JPG de 1080 × 1080 px carregado, personagens e envelope visíveis e sem sobreposição com o formulário. A prévia ficou aberta na lateral. O checkpoint também contém as duas variantes intermediárias da porta, guardadas como arquivos históricos.

## Cadastro 2 simplificado e arte final de recuperação

Checkpoint inicial limpo. Cadastro 2 mantém as seis opções com rótulos curtos, ícones e texto de 17 px. Mais dados da clínica abre os campos opcionais. Nome é o único obrigatório. Conferência manual em 1670 × 1206 px mediu três colunas de aproximadamente 245 px e gap de 12 px. Em 448 × 1134 px, opções de 378 × 48 px em uma coluna, sem transbordamento horizontal. O revisor conferiu também 1180, 390 e 320 px com o painel opcional fechado e aberto. Com dados fictícios, o navegador bloqueou conclusão com nome vazio ou só espaços, aceitou múltiplas dificuldades, permitiu usar o seletor de tempo de clínica e concluiu a simulação com o painel opcional recolhido.

Em Recuperar senha, arco e dobradiças foram ajustados e a fechadura visível foi removida no refinamento final. A chave foi mantida como referência visual. O revisor conferiu a arte final e a referência exclusiva de Recuperar senha. O coordenador confirmou o carregamento da imagem de 1080 × 1080 px e o encaixe no painel a 1670 × 1206 px. Recuperar senha ficou aberto na lateral. TypeScript e build passaram para as mudanças de formulário. A referência da arte final foi conferida na prévia.

## Nova cena para Recuperar senha — laboratório de acesso

Checkpoint anterior limpo. A nova imagem é específica de Recuperar senha. A dupla de dentistas aparece em pé, com uma chave e uma porta aberta. A revisão incremental confirmou no Login a imagem anterior e o mesmo retângulo de 487,44 × 487,44 px para ambas as artes em 1180 × 1200 px, zoom 1. Em 390 × 844 px, a regra existente oculta as ilustrações decorativas e a página não apresenta transbordamento horizontal.

Conferência manual do coordenador em 1670 × 1206 px: imagem carregada a 1080 × 1080 px e renderizada a 519,52 × 519,52 px, com personagens inteiros e sem sobreposição. Prévia aberta na lateral. TypeScript e verificação de diferenças concluídos.

## Organização dos cadastros e arte de recuperação — laboratório de acesso

Checkpoint anterior sem diferenças. Revisão restrita a Cadastro 1, Cadastro 2 e ao painel ilustrado de Login e Recuperação. A referência enviada orientou o cartão branco, o acesso à conta no alto e a separação por assunto. As perguntas e opções foram preservadas, incluindo o preenchimento opcional da clínica. Recuperação usa imagem própria com a mesma dupla, nas dimensões da arte de Login.

O coordenador conferiu as três telas no navegador. Em 1670 × 1206 px, ambos os cartões mediram 840 px, com 24 px entre grupos, 12 px na grade e botão principal de 48 px de altura. Em 448 × 1134 px, cartões de 416 px e campos em uma coluna, sem rolagem horizontal na página. Seletor de tempo de clínica, escolha de dificuldade e conclusão simulada foram exercitados. Login e Recuperação carregaram artes locais distintas, ambas de 1080 × 1080 px. Viewport restaurado e Recuperação aberta.

O revisor visual conferiu capturas independentes em Chrome a 1180, 500 e 390 px de largura e sinalizou a redução inicial do campo de e-mail. Campo retornou à largura total e foi remedido pelo coordenador em 759 × 48 px no amplo. A navegação superior mantém a rolagem horizontal existente no estreito. As outras áreas e os serviços de autenticação estão fora desta revisão.

## Refinamento dos formulários de cadastro — laboratório de acesso

Checkpoint anterior sem diferenças. Cadastro 1 ampliado de 680 para 780 px e e-mail em linha inteira. Guia condicional com sinais de requisitos atendidos e validação em linha. Cadastro 2 remove o título repetido, adota ClientSelect, mantém o aviso de preenchimento opcional, aceita múltiplas dificuldades e acrescenta perguntas sobre atendimentos mais comuns e volume semanal. A opção acessível nova no seletor é desativada nos consumidores anteriores.

Revisor visual fez a conferência incremental em fonte e sinalizou mensagem de senha e foco no seletor, ajustados pelo coordenador. No navegador em 1163 × 1206 px, cartão de 780 px, e-mail de 699 px, senha de 343 px e menu de 373 px no Cadastro 2. Em 425 × 1045 px, cartão de 393 px e menu de 356 px, sem transbordamento horizontal. Com dados fictícios foram conferidos rejeição da senha sem letra, avanço com confirmação válida, duas dificuldades marcadas e retorno do foco após selecionar uma opção por Enter. Escala de viewport restaurada e Cadastro 2 aberto na lateral.

## Cadastro com layout próprio — laboratório de acesso

Pedido: retirar o gesto de apontar da arte e reservar o painel ilustrado a Login/Recuperação. Escopo incremental no laboratório, com checkpoint anterior sem diferenças. O revisor conferiu fonte, arte e escopo, sem regressão estática identificada. A nova arte mostra o dentista com uma prancheta e ambos olhando o monitor.

Conferência manual em 1163 × 1206 px. Login e Recuperação mantêm cartão de 1093 × 890 px e carregam a nova arte. Cadastro 1 e 2 usam marca acima do formulário e cartões centralizados de 680 e 840 px, sem carregar o painel ilustrado. Grade de duas colunas com intervalo de 12 px. Em 425 × 1045 px, cartões de 393 px, campos em uma coluna e sem transbordamento horizontal. Override restaurado. Testes com dados fictícios confirmaram acesso direto às duas telas, avanço por senha confirmada e perfil simulado do Google. Cadastro 1 ficou aberto na aba lateral.

## Laboratório de acesso — colaboração e dois cadastros — 13/12/2026

Escopo incremental: laboratório de acesso, arte local e orientação de recuperação. Revisor visual confirmou em fonte e na comparação das duas imagens os olhares voltados ao monitor, a navegação em quatro opções, o guia condicional, a confirmação de senha e os tamanhos de ícones. Apontou possível variação de altura e pediu conferência do estado do cadastro durante a troca de etapa.

Conferência manual do coordenador no navegador em 1163 × 1206 px. As quatro telas iniciais mediram 1093 × 890 px no cartão, painel direito 587 × 865 px e marca de 210 × 70 px com centro horizontal alinhado ao painel. Marca em y150 e título em y244 nas quatro telas. Símbolos dos provedores de 25 × 25 px. Em 469 × 1086 px, Cadastro 1 e 2 mantiveram largura de 437 px no cartão, marca na mesma posição e página sem transbordamento horizontal. A altura estreita acompanha o conteúdo. Override restaurado e captura do Login conferida.

Com dados fictícios, força ausente inicialmente e nível Forte após digitação, confirmação divergente rejeitada, senha igual abre Cadastro 2, retorno preserva o nome e escolha Google exibe perfil de teste. Conferidos acesso independente às quatro telas e ajuda de recuperação para contas externas. O envio de e-mail e a autenticação continuam simulados. Pendências anteriores preservadas.

## Revisão do laboratório de acesso — 13/12/2026

Pedido: ampliar o lado direito, manter marca e título na mesma posição ao trocar de tela, ampliar opções de acesso, detalhar a força da senha e atualizar a arte. Base inicial sem diferenças no checkpoint. Escopo restrito às telas do laboratório e à arte local. Revisor incremental apontou a necessidade do símbolo da Apple, identificação visível de Hotmail, uma distinção entre requisitos mínimos e nível forte, e possível deslocamento da imagem. O coordenador ajustou esses pontos e fez a conferência manual.

Em viewport efetivo de 1163 × 1206 px, logo de 210 × 70 px na posição (574,150) e título na posição (574,244) em login, cadastro e recuperação. Campos de 494 × 48 px com texto de 16 px. Capturas das três telas conferidas. Em viewport efetivo de 418 × 970 px, sem transbordamento horizontal e com os três botões de provedor cabendo nos 105 px internos de cada um. Override restaurado. A arte mostra dois profissionais e seis símbolos.

Conferidos cadastro com e-mail, rejeição de senha sem símbolo, níveis fraca/média/forte, recuperação com confirmação divergente e uso simulado de Google, Microsoft e Apple. A integração real com os provedores permanece fora da prévia. TypeScript e build concluídos. Demais pendências visuais anteriores preservadas.

## Laboratório de acesso — 13/12/2026

Pedido: login, cadastro odontológico curto e recuperação de senha, em prévia separada. A primeira referência orientou a divisão do layout e a segunda orientou a ilustração editorial original. Escopo: três telas em `app/laboratorio/acesso/`, arte local e atalho no índice do laboratório. O checkpoint anterior já registrava diferença no documento de geração masculino do ROC.

O revisor visual acionado conferiu o escopo estaticamente e apontou o zoom operacional herdado e o botão de senha dentro do rótulo. A rota passou a usar zoom 1 e o campo ganhou rótulo vinculado por ID. O coordenador confirmou manualmente no navegador. Em viewport efetivo de 1910 × 1075 px, o cartão mediu 1080 × 672 px, título com token de 32 px, campo de 38 px, gap de formulário de 12 px, arte carregada e sem rolagem horizontal ou vertical. Em 582 px, o cadastro mostrou duas colunas e, em 418 px, uma coluna sem transbordamento horizontal. A arte decorativa é oculta em tela estreita para priorizar o formulário. Capturas de entrada e cadastro inspecionadas durante o teste. A largura temporária foi restaurada.

Em dados fictícios, foram exercitados entrada, visibilidade de senha, cadastro com e sem perfil, retorno com retenção dos campos e recuperação com rejeição de confirmação diferente. As três rotas retornaram 200, assim como o índice e a arte. Os fluxos são simulações locais. Escopo das verificações anteriores preservado.

## Compras — cotações e identificação dos marketplaces — 19/10/2026

Pedido: organizar fornecedor/data/valor abaixo do gráfico e tornar marketplaces visuais com logos. Agora cotações são cards e os quatro marketplaces mantêm os links em tiles com ícones locais obtidos dos próprios sites. Histórico/dados/gráfico preservados; só a listagem visual usa recentes primeiro. Grade considera largura do painel e viewport; cores por tokens nos dois temas. Revisor incremental sem achado estático confirmado. TypeScript/build conferidos; **validação visual incompleta**, sem navegador/medidas ou captura posterior. Evidências e baseline em `.visual-review/compras-cotacoes-2026-10-19/`; fontes dos ícones em `public/brand/marketplaces/README.md`. Demais pendências anteriores preservadas.

## Tema noturno global — todas as famílias — 19/10/2026

Usuário relata que a cobertura anterior ainda era incompleta e exige todas as abas. Ampliadas receitas compartilhadas de controles, botões de linhas sem classe, modais, abas, seleção, ranking e NotificationCenter; corrigida a especificidade de ajuda/sino. Matriz global de cobertura **de fonte** e evidências em `.visual-review/noturno-global-2026-10-19/`. Build e onze contratos de paleta/escopo passaram. Revisor apontou três exceções, corrigidas: diálogo de etapas, chips de investimento e variante destrutiva de rodapé. Não houve inspeção visual: origem segue bloqueada. Todas as famílias continuam com **verificação visual incompleta** até conferência real, sem apagar pendências históricas. Checkpoint registra estado técnico, não aprovação.

## Modo noturno — prints de Pacientes e Mensagens — 19/10/2026

Os prints enviados pelo usuário confirmaram que a entrega anterior deixou fundos claros em cabeçalhos de tabelas, ações e indicação e fundos quadrados nos wrappers dos filtros. Corrigidas essas regras compartilhadas e os estados/contadores de filtros de Mensagens, sem alterar layout, conteúdo ou medidas. Evidência anterior, baseline, patch e relatório em `.visual-review/noturno-prints-2026-10-19/`. Build e diff-check passaram; revisor incremental acionado. **Conferência visual posterior continua incompleta**: os prints são anteriores e a origem permanece bloqueada. Preservar pendências e não promover nenhuma área a aprovação visual.

## Retorno sobre o modo noturno — 19/10/2026

Usuário informa que segue igual: **modo noturno não concluído/validado globalmente**. Correção adicional de portais fora de main, propagação e limpeza do atributo do tema no documento e importação do CSS no layout raiz; controles secundários Financeiro/Documentos tratados. TypeScript/build e dois contratos isolados passaram. Evidências e limites em `.visual-review/correcao-noturno-2026-10-19/`. Acesso à aba foi retentado e negado por política. Não há prova visual das correções ou das demais telas: manter todas as pendências visuais anteriores.

## Sete ajustes anotados e modo escuro — 19/10/2026

Implementados os pedidos autorizados para Agenda, Consultas, CRM, Compras, etapas numeradas, Configurações → Plano e tema escuro operacional. Escopo e comparação com estado anterior em `.visual-review/ajustes-anotados-2026-10-19/RESUMO.md`, `before/` e `alteracoes.patch`; alterações Git preexistentes não pertencem automaticamente a esta tarefa. DESIGN_SYSTEM.md atualizado com os padrões explícitos e exceção de separação de Consultas.

Revisor visual acionado pela configuração explícita e rechecado após correções; nenhum achado estático aberto. TypeScript/build e 54 contratos isolados passaram, `git diff --check` limpo. **Verificação visual incompleta em todas as sete áreas**: sem acesso à origem bloqueada, sem capturas, medidas, viewport/zoom ou teste amplo/estreito. Nenhuma tela foi aprovada; revisão geral de modo escuro permanece pendente no navegador. Relatório do revisor em `revisor.md` na pasta da tarefa. Checkpoint capturado somente como estado técnico após consolidar evidências, sem alterar aprovação e mantendo pendências históricas.

## Fontes dos quatro insights de Início — 19/10/2026

Pedido: aumentar discretamente as fontes dos quatro cards abaixo de “O que eu faria agora”. Mudança desta tarefa somente no bloco `.gest-redesign .home-insight-grid` de `module-design-system.css` e no padrão documentado: título 17→18 px, resumo 12→13 px, ação 11→12 px, classificação 8→9 px. Família, peso, cores, intervalos, preenchimento e altura mínima declarada preservados; resumo continua limitado a três linhas. Demais diferenças dos 23 arquivos indicados pelo checkpoint são anteriores e não pertencem a esta tarefa.

Revisor `revisor_visual_docclin` acionado: revisão estática incremental sem bug concreto; seletores específicos do Início e precedência sobre as regras legadas conferidos, incluindo o `!important` preexistente do resumo. `git diff --check` passou. Verificação visual incompleta: navegador da origem continua bloqueado conforme histórico; não houve medida real ou conferência de novas quebras/cortes. Checkpoint visual não atualizado como aprovação; pendências anteriores preservadas.

## Largura de Início — 19/10/2026

Pedido: igualar as margens laterais de Início às outras abas. Antes desta tarefa, `.gest-ai-home` tinha limite legado de 1360 px e margens automáticas dentro do contêiner compartilhado. Alteração limitada a `max-width:none` e `margin-inline:0` no seletor `.gest-redesign .gest-ai-home`, em `module-design-system.css`, e registro da regra no DESIGN_SYSTEM.md. O preenchimento responsivo de `.v2-page` permanece responsável pelo recuo. Nenhuma alteração nos demais arquivos preexistentes pertence a esta tarefa.

Revisor `revisor_visual_docclin` acionado: conferência estática incremental sem bug concreto; especificidade supera as regras legadas, com um consumidor JSX no Início. `git diff --check` passou. Verificação visual incompleta: acesso ao navegador segue bloqueado pela política previamente informada; sem medidas reais, capturas ou aprovação de aparência nesta tarefa. Checkpoint de aprovação não atualizado e demais pendências preservadas.

## Ajustes solicitados de Início e Relatórios — 16/10/2026

Pedido: remover prefixos redundantes dos títulos dos cards de Relatórios, distinguir quantidades; em Início sem registros, no máximo quatro cards com fundo cinza, títulos legíveis e “Sem registro no momento”; explicação junto ao título no ícone informativo.

Estado anterior: diff do checkpoint sem alterações no início desta tarefa. Preservados os demais ajustes preexistentes. Alterações atuais somente em `app/inicio/page.tsx` (apresentação dos títulos, variante vazia, limite visual e escolha de indicadores) e nas regras iniciais de `module-design-system.css`. Chaves de indicadores e preferências salvas preservadas. O informativo já havia sido implementado em outra tarefa; nesta execução foi confirmado na UI, sem nova alteração.

Coordenador conferiu no navegador: onze categorias de Relatórios, com títulos sem prefixos redundantes e identificação de quantidades de origens distintas. Em Início, viewport DOM amplo1777×1272, zoom do app observado≈1,20: quatro cards com fundo rgb(241,243,245), altura renderizada158,40px≈132pxCSS, sem corte horizontal nos títulos. No estreito, viewport DOM efetivo520×1125 (override390×844): quatro cards132px, títulos íntegros e sem transbordamento global; captura da parte inferior inspecionada. Override restaurado. Tema escuro: fundo rgb(26,38,52), texto rgb(237,243,248), tema claro restaurado.

Origem vazia separada3002: selecionar Contas a pagar promove o indicador ao início, mantendo quatro e a preferência após recarregar. Origem3001 com registros fictícios: dez indicadores salvos voltam a aparecer; o limite vazio não apagou a configuração. Tooltip junto a “O que eu faria agora” abriu e fechou por Escape. Não foram arquivadas capturas em disco; imagens e medidas emitidas na conversa.

Revisor delegado executou revisão estática incremental, sem navegador disponível. Identificou que zero não significa ausência de registros: critério corrigido para consultar também as fontes de cada indicador. Identificou divisão0/0 em Rosca com registros zero: participação agora usa0 quando denominador for zero/não finito, correção confirmada estaticamente. Essas verificações não aprovam todos os modos de gráfico ou todos os estados com dados.

Validação: TypeScript e build finais concluídos com código0. Resultado: **conferido no escopo descrito**, com cobertura visual manual do coordenador e revisão estática delegada. Demais pendências anteriores continuam abertas; checkpoint técnico não as aprova.

## Notas de Início, Consultas e Investimentos — 16/10/2026

Pedido: quatro insights resumidos (máximo três linhas), explicação no ícone de informação e detalhes ao clicar; Consultas com base branca/cinza e pendências superiores a 24 horas em amarelo; compactar controles e tipografia de Investimentos conforme o padrão salvo.

Estado anterior: repositório com numerosas alterações preexistentes. Comparação inicial com checkpoint sem diferenças. Escopo efetivo desta tarefa: `page.tsx` (apenas insights), `ClinicalDrafts.tsx`, bloco inicial de `module-design-system.css` e opção local de contenção no `InfoHint.tsx`. Alterações anteriores de Pagamento e demais áreas não pertencem a esta tarefa.

Revisor personalizado `revisor_visual_docclin` executado por delegação, com configuração explícita. Revisão **estática**, não manual no navegador: quatro recomendações, resumo limitado, diálogo de detalhes, cores dos rascunhos, limiar de 24 horas, especificidade dos controles de Investimentos e preservação de campos/cálculos conferidos. Resultado nas três áreas: **Verificação incompleta**.

Achado estático do revisor: explicação extensa poderia exceder a altura disponível do popover. Acrescentada opção `fitViewport`, ativada somente no informativo dos insights, que limita a altura restante da viewport e permite rolagem interna. Segunda revisão identificou conflito com `pointer-events:none` e fechamento ao rolar; variante agora permite foco/interação e ignora rolagem/clique internos, mantendo fechamento externo e por Escape. Revisor confirmou resolução estática na terceira conferência. Outros consumidores mantêm comportamento anterior.

Limitação: navegador bloqueado nesta sequência; não houve contorno, capturas, medidas reais, viewport/escala/zoom registrados ou aprovação de aparência. Pendentes: encaixe amplo/estreito, tema escuro, menus abertos, textos longos dos objetivos e estados expandidos. Pendências anteriores permanecem abertas. Checkpoint técnico não equivale a aprovação visual.

## Estado

- Configuração TOML criada e validada. Revisor iniciado por delegação explícita que leu o arquivo; descoberta automática pelo carregador ainda não comprovada.
- Nenhuma tela aprovada por este registro. Primeiro escopo: Financeiro; próximo: Relatórios.
- Referências: DESIGN_SYSTEM.md, tokens e componentes aprovados; Manutenção para espaçamento.
- Preservar mudanças locais anteriores e não atribuí-las à configuração do revisor.
- Etapa de configuração e teste do agente de design concluída por delegação explícita; auditoria geral inicial registrada abaixo. Isso não é aprovação irrestrita de todas as telas/estados.

## Pontos de controle

`python3 scripts/visual-review-checkpoint.py diff` compara os arquivos com `.visual-review/checkpoint.json`. `capture` salva uma base, incluindo arquivos não versionados. O snapshot é um registro técnico, não aprovação visual. Só o coordenador o avança após consolidar o relatório. Pendências continuam abertas mesmo quando os hashes avançam.

Sem checkpoint válido, registrar a limitação e revisar apenas o escopo solicitado, sem varredura global. Áreas já verificadas voltam à revisão quando afetadas por mudanças. Mudanças globais exigem avaliar consumidores e registrar o alcance real.

## Registro de cada revisão

- Data, pedido, referência e escopo.
- Revisão Git, estado local anterior e diferenças desde a base.
- Tela/estado, viewport, escala, zoom, imagens e medidas reais.
- Resultado por área: Conferido / Com divergências / Verificação incompleta.
- Divergência: elemento, esperado, observado, referência e evidência.
- Consumidores afetados, áreas não verificadas e pendências anteriores.
- Correções verificadas e snapshot correspondente.

## Pendências iniciais

- Confirmar descoberta automática do agente personalizado pelo carregador do Codex. O diagnóstico local inclui a regra do AGENTS.md, mas não fornece essa comprovação.
- Corrigir sobreposição no Financeiro estreito somente em tarefa posterior autorizada; a configuração do revisor não altera o aplicativo.
- Validar demais abas e estados apenas quando solicitados ou afetados por mudanças.
- Relatórios e demais áreas não revisados.

## Teste inicial — 16/10/2026

Pedido: configurar e testar o revisor, preservando o app. Escopo: Financeiro, Visão geral. Estado local anterior: vários arquivos alterados e não versionados já existentes, inclusive Financeiro e estilos compartilhados; nenhum achado abaixo é atribuído à configuração.

### Conferências no navegador

| Área/estado | Medida observada | Resultado |
| --- | --- | --- |
| Amplo, viewport DOM 1707 × 960, escala app 1,26, DPR 1,5 | Cabeçalho 52,92 px renderizados = 42 px CSS; submenu→indicadores e indicadores→gráficos 15,12 px renderizados = 12 px CSS; gap dos indicadores 17,64 px renderizados = 14 px CSS | Intervalos amostrados conformes aos tokens |
| Indicadores e títulos dos gráficos amostrados, amplo | Quatro indicadores com 166,68 px renderizados de altura; títulos amostrados Geist, 16 px CSS, peso 650, rgb(82,106,128) | Consistentes entre si; não equivale a aprovação de toda tipografia/cor |
| Primeiro gráfico visível, amplo | Título, eixos e legenda legíveis na captura | Sem sobreposição visível nesse estado |
| Estreito, viewport DOM efetivo 520 × 1125, escala app 1, visualViewport.scale 1 | Cabeçalho y148–190; submenu y190–237; ações y197,75–346,75; indicadores a partir de y249 | **Com divergências:** ações sobrepõem submenu e primeiro card |

No estreito, “Novo indicador” ocupa y197,75–228,75 sobre o submenu; filtros ocupam y237,75–307,75 e engrenagem y358,75–392,75 sobre o primeiro indicador. Esperado: blocos sem sobreposição. O coordenador reproduziu os retângulos via DOM e confirmou a captura visual. Evidência emitida na conversa; imagem não arquivada em disco. Referência: estrutura e espaçamento do DESIGN_SYSTEM.md.

O override solicitado foi 390 × 844, mas o ambiente entregou 520 × 1125; não declarar teste em 390 px. Override restaurado ao final. Submenu estreito mantém linha única, botões de 40 px e indicação de opções ocultas.

### Limites e resultado

**Com divergências**, com cobertura parcial. Não verificados: outras abas financeiras, Relatórios, menus abertos, hover/foco, tooltips, modo escuro e comparação visual viva com Manutenção. Comparação de espaçamento foi contra tokens documentados. Não houve correções nem aprovação global do app.

Configuração: campos TOML obrigatórios validados; modelo/permissões herdados. Não foi comprovada seleção automática do agente pelo nome. A execução de teste foi um subagente real com leitura explícita da configuração.

Checkpoint: oito cenários passaram em repositório temporário (base ausente, sem mudanças, modificação, adição não versionada, exclusão, JSON inválido, schema inválido e hashes inválidos). O bug de raiz JSON não objeto foi corrigido antes da captura inicial. O snapshot inicial representa estado técnico e cobertura parcial acima, mantendo todas as pendências abertas.

### Segundo teste incremental

Snapshot inicial salvo com 222 arquivos relevantes. Duas comparações do coordenador e uma execução adicional do revisor retornaram listas vazias de adições, exclusões e modificações. Na segunda execução o revisor não reabriu o navegador nem repetiu inspeção visual, preservando as pendências. Ausência de mudanças não significa aprovação visual.

O reaproveitamento da revisão também depende da referência, tema, escala, viewport e estados/dados relevantes permanecerem aplicáveis. Se esses fatores mudarem ou o usuário solicitar nova conferência, revisar o escopo correspondente mesmo sem alteração de arquivos. Pendências conhecidas não exigem nova inspeção sem correção, mudança relevante ou solicitação.

## Refinamento da referência Manutenção — 16/10/2026

Pedido do usuário: reduzir altura da barra superior sem reduzir pesquisa, ícones ou conta; centralizar valores dos filtros; compactar quantidade por página e paginação mantendo fontes; preservar título, cards e espaçamentos como referência. Alterações limitadas ao CSS compartilhado e documentação. Barra superior é global; ajustes de filtros/paginação estão limitados à referência Manutenção enquanto o usuário define o padrão.

Conferência **manual do coordenador** no navegador, viewport DOM 1707 × 960, escala app 1,26:

- Barra: de 62 para 54 px CSS; pesquisa permanece 32 px e conta 34 px. Controles centralizados verticalmente.
- Título: 32 px, peso 560, rgb(13,23,45), preservado. Engrenagem permanece 34 × 34 px CSS, à direita.
- Indicadores: altura renderizada 166,68 px preservada; gap compartilhado de 14 px e intervalo seguinte de 12 px preservados.
- Quatro valores dos filtros com centro geométrico coincidente com a caixa (desvio menor que 0,001 px renderizado); altura 38 px e fonte 12 px preservadas.
- Quantidade por página: 48 × 28 px CSS; fonte 12 px preservada.
- Paginação: 28 × 28 px CSS; fonte 12 px preservada.
- Captura visual emitida na conversa; sem imagem arquivada em disco.

Limites: o revisor delegado confirmou o escopo incremental e as regras estaticamente, mas não teve navegador disponível nesta execução. Não atribuir a ele a inspeção visual feita pelo coordenador. Largura estreita, dropdowns abertos e amostra visual de Início ainda não conferidos nesta alteração. O texto longo de ordenação usa reticências no espaço disponível. Não foi feita padronização do aplicativo inteiro; demais pendências anteriores continuam abertas.

### Igualar tabela→gráfico a indicadores→tabela

Pedido posterior: manter abaixo da tabela o mesmo intervalo existente abaixo dos quatro indicadores. Coordenador mediu antes 12 px CSS entre indicadores/tabela e 16 px entre tabela/gráfico. Regra específica da referência Manutenção passou a reutilizar `--module-content-space`, sem nova medida local. Conferência manual no navegador, viewport 1707 × 960, confirmou 15,11458 e 15,11459 px renderizados, respectivamente (ambos 12 px CSS na escala do app). Revisor delegado conferiu seletor/adjacência estaticamente, sem divergências. Demais pendências permanecem abertas.

### Filtros de volta à esquerda

Usuário rejeitou a centralização experimental. Removidos somente os quatro blocos CSS de grid/centralização. Coordenador conferiu visualmente no navegador e mediu os quatro triggers: display flex, texto alinhado à esquerda e altura de 38 px CSS. Espaçamento abaixo da tabela permanece 12 px. Documentação atualizada; revisor conferiu a reversão estaticamente. Esta decisão substitui a centralização registrada acima.

### Espaço antes da indicação e definição global

Usuário pediu aumentar o respiro antes de “INDICAÇÃO PARA ESTA ÁREA”. Medição no navegador detectou margem inferior preexistente de 18 px no bloco anterior; a regra consolidada agora zera essa margem e dá ao rodapé margem superior de 40 px, sem alterar a altura interna da faixa. Em Manutenção, viewport 1707 × 960, medidos 50,3958 px renderizados (40 px CSS), margem anterior 0 e altura interna preservada de 63,0456 px CSS. Revisão estática inicial do delegado foi complementada pela medição manual do coordenador, que identificou e resolveu a soma de margens.

Depois, o usuário definiu explicitamente o intervalo dos quatro indicadores até a caixa seguinte como padrão vertical global entre caixas. Documento e token `--module-section-space` atualizados para 12 px, igual a `--module-content-space`. A separação maior da indicação é uma exceção solicitada separadamente. Não declarar todo o app validado: consumidores do token global e estilos legados ainda precisam de conferência incremental antes da entrega da padronização completa.

## Consolidação e revisão geral inicial

Usuário autorizou extrair os demais padrões de Manutenção e revisar o app antes do agente funcional. Foram consolidados título operacional (32 px/560/cor por tema), altura das ações principais (34 px), paginação das listas equivalentes e row-gap dos grids entre caixas. Preservados gaps horizontais e preenchimentos internos. Cabeçalhos estreitos com ações ganharam altura adaptativa; no Financeiro, ações ficam em segunda linha. A grade de Equipe foi contida para a tabela usar sua rolagem interna sem ampliar a página. Apenas CSS e documentação foram alterados nesta consolidação.

### Cobertura real

Conferência manual do coordenador via navegador, viewport DOM amplo 1707 × 960: **25 entradas principais abertas** — Início, Assistente, Agenda, Tarefas, Consultas, Pacientes, Mensagens, CRM, Propostas, Vendas, Catálogo, Estoque, Manutenção, Documentos, Ordens de Serviço, Compras, Fornecedores, Financeiro, Precificação, Relatórios, Ponto, Colaboradores, Investimentos, Primeiros passos e Configurações. Os nomes são os rótulos visíveis atuais; não renomeados por esta tarefa.

Títulos operacionais amostrados nessas entradas: 32 px, peso 560, cor rgb(13,23,45); cabeçalho global 54 px; cabeçalhos compactos 42 px no amplo; indicadores com gap vertical 12 px e horizontal 14 px. A saudação de Início mantém seu papel próprio de 36 px. Ações aninhadas em Tarefas foram rechecadas após consolidação: todas 34 px. Ícones de informação e botões internos de controles segmentados preservam dimensões próprias.

Conferência estreita (override solicitado 390 × 844; viewport DOM real **520 × 1125**): Financeiro, Manutenção, Relatórios, Pacientes, Ponto, Consultas, Tarefas e Colaboradores. Após correção, Financeiro: ações terminam em y350,75, dentro do cabeçalho; submenu começa y362,75. Tarefas: ações e cabeçalho terminam em y256; próximo bloco inicia y256, sem sobreposição. Relatórios: botões y144–178 dentro do cabeçalho y140–182. Colaboradores: página com largura de 520 px; tabela com rolagem interna (483 px de área e 1117 px de conteúdo), sem transbordamento global. O transbordamento detectado inicialmente em Colaboradores foi corrigido e rechecado no amplo e estreito.

Tema escuro amostrado em Manutenção e Financeiro: título operacional rgb(237,243,248), mesmas dimensões; tema claro restaurado. Capturas de Financeiro e Relatórios estreitos foram inspecionadas e emitidas na conversa. Viewport temporário restaurado.

Auditoria estática global do revisor delegado: famílias de listas operacionais; Clientes/Compras/Assistente/Ponto/Equipe; clínica; Financeiro/Relatórios; kanban/Atendimento; Agenda/Investimentos/Configurações; Início/Loja. Rotas públicas e laboratórios são variantes separadas. A auditoria estática não é prova visual; medições acima foram feitas pelo coordenador.

### Validação e limites

- Build Vinext final concluído com código 0 em 16/10/2026; TypeScript sem erros após a consolidação. Avisos de tamanho de chunks e classificação estática de rotas não impediram o build.
- Configuração TOML e execução delegada testadas; reconhecimento automático pelo carregador ainda não comprovado. As instruções do projeto permitem informar essa limitação e executar com leitura explícita.
- Revisão geral não é teste de todas as funções. Ficha de paciente com dados, todos os submenus, dropdowns, estados vazios/com dados, tooltips e todos os breakpoints não foram integralmente cobertos. Sem afirmação de aprovação global ou ausência absoluta de divergências.
- A inspeção de todos os fluxos funcionais pertence à etapa seguinte, com ambiente/dados de teste isolados e relatório de cobertura.

### Fechamento da configuração de design

Revisor delegado concluiu revisão estática final sem bug concreto nos seletores examinados (títulos, ações, intervalos, cabeçalho responsivo do Financeiro e contenção da tabela de Equipe). Não repetiu navegador nem varredura global. A sobreposição estreita do Financeiro registrada no teste inicial foi corrigida e rechecada pelo coordenador conforme medidas acima. Configuração e consolidação encerradas; cobertura visual parcial permanece explicitamente delimitada. Este fechamento não aprova estados não examinados nem substitui aprovação visual do usuário. Próxima etapa: configuração e auditoria funcional em registro separado.
# Cadastro 2 e agenda opcional no Laboratório — 14/12/2026

Pedido: mostrar a configuração inicial da agenda após o Cadastro 2, com opção de adiamento e sugestões conforme as prioridades selecionadas. Referência: variante de cadastro aprovada e tokens do DESIGN_SYSTEM.md. O checkpoint anterior não tinha diferenças. A revisão incremental identificou mudanças em AccessLab.tsx, acesso.css e README do laboratório. Alterações já existentes no seletor compartilhado, índice e imagens não integraram o pedido.

**Conferido** pelo revisor visual personalizado no Chrome, em 1440 × 782 (DPR 2) e 400 × 850 (DPR 1), escala e zoom CSS 1. Cards de 840 e 368 px, raio 30 px, campos e ações primárias de 48 px, 12 px entre itens e 24 px entre grupos, fonte Geist. Capturas de agenda, seleção e confirmação sem extravasamento horizontal do documento. A faixa de navegação da prévia continua rolável no estreito, com corte parcial do último rótulo já existente.

Coordenador conferiu no navegador lateral em 1670 × 1206, escala 1, com captura da configuração, card de 840 px e intervalo de 24 px entre dias e horários. Com dados fictícios, testou nome obrigatório, ausência de dia selecionado, término anterior ao início, confirmação de múltiplos dias e sugestões selecionadas, além de Fazer depois. TypeScript, build e diff passaram. O escopo é de simulação local. Produção, persistência e automações reais não fazem parte da verificação. Pendências anteriores permanecem.

## Espaçamento dos formulários de acesso — 14/12/2026

Pedido: foco inicial no e-mail do login, espaçamento uniforme em quatro telas, ações no rodapé dos cadastros e rótulos simplificados. Referências: DESIGN_SYSTEM.md e variante existente de cadastro. O checkpoint anterior estava limpo. Alterações incrementais em AccessLab.tsx e acesso.css. Alterações locais anteriores no seletor, índice e imagens ficaram fora do escopo.

Conferido no navegador lateral a 1670 × 1206, escala 1, e pelo revisor visual personalizado em 1440 × 782 e 400 × 850, escala 1. Os quatro formulários apresentaram intervalos de 24 px entre blocos, usando duas unidades do token de seção. Foco no e-mail confirmado após hidratação. No Cadastro 1, Entrar e Continuar têm o mesmo centro vertical em tela ampla e empilham no estreito. No Cadastro 2, pergunta e Nome da clínica compartilham Geist 15 px/600. Nenhum transbordamento do documento nas medidas coletadas. A navegação horizontal estreita mostra parcialmente o último rótulo, comportamento preexistente. Um clique durante o build exigiu recarregar no teste do revisor. A navegação completa entre as quatro telas funcionou no teste do coordenador. Revisão de apresentação e navegação, sem submissão de credenciais. TypeScript, build e diff passaram.

## Navegação de retorno nos formulários de acesso — 14/12/2026

Escopo incremental: AccessLab.tsx e acesso.css. Referências: DESIGN_SYSTEM.md e variante de formulários do laboratório. Checkpoint inicial sem diferenças. Alterações anteriores no seletor, índice e imagens ficaram fora do escopo.

Conferido pelo revisor visual em 1440, 1120, 1121, 900 e 400 px de largura na recuperação, altura de 850 px, escala 1. O link de 34 px começa à esquerda do formulário e a marca fica abaixo com 12 px de intervalo até 1120 px. Em 1121 px as caixas ficam separadas horizontalmente por 9 px. Cadastro 2 em 1440 e 400 com Voltar à esquerda e 12 px antes do título. Link Entrar em ambos os cadastros no lado esquerdo com 16 px, peso 700 e sublinhado. Corte parcial da última aba rolável no estreito é preexistente. A coordenação conferiu na aba lateral em 1163 × 1206, validou os destinos da recuperação e do Cadastro 2 e testou a volta da configuração da agenda para a conclusão do cadastro. TypeScript, build e diff passaram.

## Retorno abaixo de Solicitar link — 14/12/2026

Pedido: mover Voltar ao login para imediatamente abaixo de Solicitar link. Escopo incremental em AccessLab.tsx e acesso.css, com checkpoint inicial limpo. Reutilizados botão de texto e token de seção do laboratório. Alterações locais anteriores no seletor, índice e imagens ficaram fora do escopo.

Conferido na aba lateral em 1670 × 1206 e pelo revisor visual em 1440 × 850 e 400 × 850, escala 1. Link alinhado à esquerda com 12 px de intervalo após Solicitar link e altura de 34 px. Destino Login confirmado por clique. Na etapa simulada de nova senha, o mesmo link fica 12 px após Redefinir senha. Sem extravasamento horizontal na amostra do revisor. Corte parcial da última aba rolável no estreito é preexistente. TypeScript, build e diff passaram.
