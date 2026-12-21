# DOCCLIN | Handoff de front-end • Conta e acesso

**Escopo fechado — fluxos 7, 8, 9 e 10.** Este documento é a especificação para montar as interfaces. Os textos entre aspas são a copy de tela. Substituir valores entre chaves pelos dados que o sistema fornecer. Para demonstrar, usar a clínica fictícia Clínica Exemplo, o perfil Recepcionista e o e-mail equipe@example.com.

## Como as quatro experiências se conectam

| Se acontecer isto | Mostrar |
| --- | --- |
| A pessoa abriu o convite e ainda precisa confirmar que quer entrar na equipe | 7 · Aceitar convite |
| O link de convite ou de recuperação perdeu a validade, foi usado ou não pôde ser identificado | 8 · Link indisponível |
| A pessoa não pode entrar na clínica como um todo | 9 · Acesso à clínica |
| A pessoa continua na clínica, mas perdeu acesso a uma tela ou ficou sem módulos liberados | 10 · Acesso a módulos |

**Vocabulário.** A conta identifica a pessoa pelo e-mail. O vínculo associa a conta a uma clínica. O perfil descreve sua função. As permissões determinam quais módulos ela pode abrir. Uma pessoa pode ter conta e ainda aguardar o aceite do convite, ou pertencer à equipe e não ter nenhum módulo liberado.

**Responsabilidade do front.** Montar componentes, variações, navegação visual e eventos descritos abaixo. Usar dados fictícios para visualizar cada estado. A integração fornece os estados confiáveis e executa as ações. Não criar regras de autorização, novos endpoints, tabelas, disparos de e-mail, pagamentos ou rotas públicas. Nenhum botão deve simular uma confirmação bem-sucedida em produção.

**Referências visuais.** Reutilizar Geist, cores, espaçamentos, ilustrações, campos e botões existentes. Para 7 e 8, seguir Entrar e Recuperar senha. Para 9, um cartão central com a marca, sem a interface interna. Para 10, seguir os cards internos do DOCCLIN, preservando o cabeçalho e a lateral. Sem alertas nativos do navegador. Em telas estreitas, formulário em uma coluna, ação principal em largura total, textos quebrando sem cortar e-mail ou nome da clínica. Nenhuma informação essencial deve depender da ilustração.

## 7 · Aceitar convite para a equipe

### Por que existe

Um administrador convida uma pessoa em Configurações → Usuários e acessos. O convidado clica no e-mail e chega ao DOCCLIN. O objetivo é entrar em uma clínica que já existe. Não pedir dados da empresa, escolha de plano nem cadastro de uma segunda clínica. O envio do e-mail e a abertura do link, por si sós, não liberam os módulos.

### Composição, de cima para baixo

1. Logo DOCCLIN e identificação “Convite para a equipe”. Na área ilustrada, usar “Boas-vindas ao DOCCLIN” e “Seu acesso à equipe começa aqui.”
2. Título e descrição da variante abaixo.
3. Bloco de resumo com três linhas somente para leitura. “Clínica” com {clínica}, “Perfil” com {perfil} e “Conta convidada” com {e-mail validado}. O e-mail não é editável. Se uma informação não tiver sido validada, não inventar um valor nem copiar da URL.
4. Campos de senha somente na variante 7A.
5. Área de erro junto ao campo correspondente ou antes da ação principal.
6. Botão primário “Aceitar convite e entrar”. Abaixo, “Voltar ao login”. Sair da tela não aceita nem cancela o convite.

### 7A · Pessoa que ainda precisa criar senha

**Título** — “Crie sua senha”  
**Texto** — “Você recebeu um convite para fazer parte da equipe de {clínica} como {perfil}. Crie uma senha para aceitar o convite e entrar.”

- Campo “Nova senha”, obrigatório, oculto por padrão. Ajuda permanente “Use pelo menos 8 caracteres.” Campo “Confirmar senha”, também obrigatório. Cada campo tem seu próprio controle “Mostrar senha” ou “Ocultar senha”.
- Erros de preenchimento — “Digite sua senha.”, “Use pelo menos 8 caracteres.” e “As senhas não coincidem.” Manter os valores ao corrigir e focar o primeiro erro. Permitir colagem e gerenciador de senhas.
- Ao confirmar, a integração define a senha e pede o aceite. Se só a senha tiver sido salva, aguardar a resposta do aceite. Nunca exibir “Acesso liberado” por ter concluído apenas a primeira etapa.

### 7B · Pessoa que já tem senha, inclusive em um novo convite

**Título** — “Entrar na equipe de {clínica}”  
**Texto** — “Você foi convidado para participar da equipe como {perfil}. Seu acesso começa quando você aceitar o convite.”

Mostrar o resumo e os mesmos botões. Remover completamente os dois campos de senha e suas instruções. Esta pessoa já tem conta, mesmo se tiver sido removida da clínica anteriormente. Não pedir senha nova, não mostrar “Esqueci minha senha” e não aceitar automaticamente.

### Estados e transições

| Estado recebido | O que montar | Próxima ação |
| --- | --- | --- |
| Verificando | “Verificando seu convite…” com indicador de carregamento. Sem resumo ou formulário até a validação. | Aguardar 7A, 7B, erro ou 8. |
| Enviando | Botão “Aceitando convite…” com indicador. Bloquear duplo clique e Enter repetido. | Aguardar resposta. |
| Aceito | “Convite aceito. Abrindo a clínica…” durante a transição. | Ir para /inicio na clínica do convite. Se a integração já redirecionar, dispensar tela de sucesso. |
| Conta diferente | “Este convite pertence a outra conta. Entre com o e-mail que recebeu o convite.” Ocultar resumo e campos. | “Trocar de conta” solicita saída segura e retorno ao login. Não conceder acesso. |
| Sem vaga confirmada | “A clínica atingiu o limite de usuários. Peça ao administrador para liberar uma vaga.” | “Voltar ao login”. Não oferecer compra ao convidado. |
| Falha sem motivo específico | “Não foi possível aceitar o convite. Peça à clínica para conferir o prazo e o limite de usuários.” | Manter opção de voltar ao login. |
| Falha temporária | “Não foi possível verificar seu convite agora.” | “Tentar novamente” revalida a sessão antes de apresentar o formulário. |
| Link vencido ou inválido | Remover o formulário. | 8A. |

**Teste visual obrigatório.** Exibir lado a lado 7A e 7B com a mesma clínica. Confirmar que 7B não tem campo de senha, que o nome longo quebra no celular e que o estado de carregamento não exibe a tela de login por um instante.

## 8 · Link indisponível

### Por que existe

A pessoa veio de um e-mail, mas o link não permite concluir a ação. O próximo passo depende do tipo de e-mail. A pessoa convidada precisa de um novo convite da clínica. Quem esqueceu a senha pode pedir outro link por conta própria.

### Composição

Usar a moldura de autenticação, logo, ícone de link com aviso, título, explicação curta, uma ação principal e no máximo uma secundária. Não exibir campos de senha, dados do paciente, parâmetros da URL, token ou erros técnicos.

| Variante | Título e texto exatos | Ações e destinos |
| --- | --- | --- |
| 8A · Convite | “Convite indisponível” • “Este convite expirou, foi cancelado ou já foi usado. Se você já aceitou, entre com sua conta. Caso contrário, peça um novo convite ao administrador da clínica.” | “Ir para o login” → /entrar. O reenvio é feito pelo administrador. Não criar botão de reenvio ou redefinição de senha. |
| 8B · Recuperação | “Link de recuperação indisponível” • “Este link expirou ou já foi usado. Solicite outro para criar uma nova senha.” | “Solicitar novo link” → /recuperar-senha sem os dados do link anterior. “Voltar ao login” → /entrar. Abrir a página não envia e-mail. |
| 8C · Origem incerta | “Link indisponível” • “Não foi possível validar este link. Abra a mensagem mais recente. Se era um convite, peça o reenvio à clínica.” | “Ir para o login” → /entrar. Secundário “Recuperar senha” → /recuperar-senha. |
| 8D · Conexão falhou | “Não foi possível verificar o link” • “Confira sua conexão e tente novamente.” | “Tentar novamente” executa a verificação. “Voltar ao login” → /entrar. Não afirmar que expirou. |

**Teste visual obrigatório.** Abrir 8A e 8B no celular. Em 8A não pode aparecer o texto “definir sua senha”. Em 8B a ação principal deve voltar ao formulário de solicitação, sem repetir a URL inválida.

## 9 · Clínica indisponível ou vínculo removido

### Por que existe

O login pode estar correto e ainda assim não haver uma clínica disponível para aquela pessoa. Também pode acontecer com o sistema aberto quando o administrador remove o vínculo. Aqui o bloqueio atinge a clínica inteira. Quem vê a tela pode ser um funcionário sem poderes para resolver a situação.

### Composição

Substituir toda a área interna por fundo neutro, marca, cartão central, ícone discreto, título, texto e ações. Não deixar menu lateral, pesquisa, notificações, totais ou conteúdo da tela anterior atrás do cartão. Não usar um modal que possa ser fechado. No carregamento inicial mostrar “Verificando seu acesso…” sem exibir um erro antes da resposta.

### Variantes de texto e ação

| Estado | Título | Explicação | Ação principal |
| --- | --- | --- | --- |
| 9A · Sessão ausente ou encerrada | Entre novamente | Sua sessão terminou. Entre com seu e-mail e senha para continuar. | “Entrar” → /entrar. |
| 9B · Conta sem vínculo ativo, sem remoção conhecida | Sua conta ainda não está vinculada a uma clínica | Peça um convite ao administrador. Se já recebeu um, abra o e-mail e aceite o convite. | “Voltar ao login” → /entrar. |
| 9C · Vínculo desativado | Seu acesso à clínica foi removido | Você não tem mais acesso a esta clínica. Se precisar voltar, solicite um novo convite ao administrador. | “Trocar de conta” → sair da sessão atual e ir para /entrar. |
| 9D · Aprovação pendente confirmada | Clínica em análise | O cadastro da clínica aguarda aprovação. Consulte o responsável pela clínica para acompanhar a liberação. | “Verificar novamente” → atualizar a situação. |
| 9E · Suspensão confirmada | Acesso da clínica suspenso | O acesso da clínica está suspenso. Peça ao responsável pela clínica que entre em contato com o suporte do DOCCLIN. | “Voltar ao login”. |
| 9F · Período de acesso encerrado | Período de acesso encerrado | O período de acesso da clínica terminou. Fale com o responsável pela assinatura para continuar. | “Voltar ao login”. Sem checkout. |
| 9G · Situação não diferenciada | Clínica indisponível | A clínica aguarda aprovação ou está com o acesso suspenso. Fale com o responsável pela clínica. | “Voltar ao login”. Usar se o sistema não distinguir 9D de 9E. |
| 9H · Falha temporária | Não foi possível consultar seu acesso | Confira sua conexão e tente novamente. | “Tentar novamente” → consultar de novo. Não afirmar que houve remoção. |

**Ações secundárias.** Em 9D e 9H oferecer “Voltar ao login”. Se houver outra clínica ativa já verificada e a integração permitir seleção, priorizar “Escolher outra clínica” e manter saída como ação secundária. Não listar clínicas com vínculo removido. Nunca apresentar o seletor com opções fictícias. Trocar de conta requer a ação de saída da integração, não apenas trocar a URL.

**Transição com a tela aberta.** Ao receber a remoção, fechar ficha, prontuário, modais e menus. Remover o conteúdo anterior da página e bloquear ações pendentes. Só voltar à área interna após validação de um vínculo ativo. O botão Voltar do navegador não pode revelar dados em cache.

**Teste visual obrigatório.** Abrir a variante removida, atualizar e conferir que o usuário não vê uma tela para cadastrar outra empresa. Simular erro de rede e verificar que o texto não acusa perda de acesso.

## 10 · Módulo restrito ou conta sem permissões

### Por que existe

A conta continua ativa na clínica. O administrador apenas desmarcou uma ou mais áreas em Usuários e acessos. Exemplo real do fluxo de teste — a recepcionista estava no Ponto e perdeu Ponto, mas continuou com Agenda, Pacientes e Consultas. Se perder as quatro permissões, continua vinculada, porém sem telas de trabalho.

### Composição e comportamento

Usar o painel interno de /inicio. Substituir o conteúdo central por um card com ícone de cadeado, título, explicação e ações. Preservar identificação da conta, ajuda e saída. A lateral e a pesquisa só podem oferecer destinos permitidos. Não listar dados clínicos em notificações ou sugestões sem permissão. Não renderizar o conteúdo bloqueado em segundo plano. Não usar um alerta por cima da página anterior.

| Variante | Conteúdo | Ações |
| --- | --- | --- |
| 10A · Ainda há módulos | “Acesso a {módulo} restrito” • “Seu perfil não tem acesso a esta área. Para solicitar a liberação, fale com o administrador da clínica.” | “Abrir {destino}” leva ao primeiro módulo de trabalho permitido na ordem do menu. Exemplo “Abrir Agenda”. Se o nome anterior não estiver disponível, usar “Área restrita”. |
| 10B · Nenhum módulo | “Nenhuma área liberada” • “Sua conta está ativa nesta clínica. Peça ao administrador para liberar as áreas que você precisa usar.” | “Verificar acesso” atualiza as permissões. Ação secundária “Sair da conta”. Sem atalho para áreas proibidas. Se continuar vazio, manter o card e informar “Ainda não há áreas liberadas.” |
| 10C · Acesso devolvido | “Acesso atualizado” • “Você já pode acessar {destino}.” | Restaurar os itens no menu e oferecer “Abrir {destino}”. Se o módulo anterior voltou, preferi-lo. Caso contrário, usar o primeiro permitido. Nunca reabrir automaticamente uma ficha pessoal ou ação interrompida. |
| 10D · Consultando | “Verificando permissões…” com indicador discreto. | Desabilitar verificação repetida. Se falhar, exibir “Não foi possível atualizar seu acesso. Tente novamente.” e manter a área protegida. |

**Nomes exibidos.** A permissão Clientes corresponde a Pacientes e às fichas cadastrais. Prontuário corresponde a Consultas e ao conteúdo clínico. Atendimento corresponde a Mensagens. Ponto fica dentro de Equipe. Usar o nome reconhecível no menu e não a chave interna do banco.

**O que deve desaparecer imediatamente.** Ao perder Pacientes, fechar a ficha e ocultar resultados de pacientes. Ao perder Prontuário, ocultar anamnese, odontograma e demais seções clínicas, inclusive se acessadas pela ficha. Ao perder Ponto, remover os controles de marcação e cancelar a leitura de localização. Ao perder Agenda, retirar o calendário e os compromissos. A devolução de acesso nunca deve disparar uma ação de gravação.

**Teste visual obrigatório.** Simular retirada de um módulo, retirada dos quatro de uma vez e devolução dos quatro. Conferir a lateral aberta e recolhida, o celular e a tela após recarregar. A conta continua conectada. Se o vínculo inteiro for removido, trocar para 9C.

## Entrega para integração

| Componente sugerido | Dados que o front recebe | Eventos que o front emite |
| --- | --- | --- |
| InviteAcceptance | variante, clínica, perfil, e-mail validado, enviando, erro | aceitar com senha quando necessária, voltar, trocar conta, tentar novamente |
| LinkUnavailable | tipo do link ou desconhecido, erro temporário, verificando | ir ao login, abrir recuperação, repetir verificação |
| ClinicAccessGate | motivo, carregando, opção de outra clínica disponível | entrar, sair, trocar clínica, verificar acesso |
| ModuleAccessState | estado, módulo anterior, destino permitido, verificando | abrir destino, verificar permissões, sair |

**O que já existe no repositório.** Convites chegam a /entrar. O componente Recovery em app/laboratorio/acesso/AccessLab.tsx é reaproveitado para aceite com e sem senha. A integração atual verifica a sessão, consulta o convite, aceita e direciona para /inicio. O mesmo arquivo tem uma tela genérica de link inválido. A recuperação usa /recuperar-senha. Os estados da clínica vêm de app/inicio/AccessControl.tsx. Em app/inicio/page.tsx, AccessGate controla a entrada e a verificação de acesso ao módulo mostra “Acesso restrito”.

**O que depende de integração.** Diferenciar a origem de links vencidos, expor e-mail validado e erros específicos, separar aprovação de suspensão, oferecer seleção de clínica e identificar o módulo anterior após a devolução. Hoje alguns desses casos têm retorno genérico. Entregar as variantes isoladas com dados fictícios e manter o estado neutro quando não houver informação. Não determinar o motivo lendo partes do texto de erro.

**Checklist de entrega.** Cada variante deve poder ser aberta individualmente com dados de demonstração. Testar a 360 px e 1440 px, navegação por teclado, foco no título após mudança de estado, mensagens anunciadas por leitor de tela, botões com texto longo e contraste. Manter o tema da tela de origem. Não incluir cadastros de exemplo no ambiente real.
