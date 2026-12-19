# WhatsApp da clínica

O número conectado em **Configurações → Integrações → WhatsApp da clínica** atende os pacientes dessa empresa. O número e a conta de mensagens da Noro Code ficam reservados para as comunicações do DOCCLIN com suas clínicas.

## Preparar a homologação

1. Na Meta, configure o Embedded Signup para contas de clínicas e autorize a origem HTTPS que hospeda o DOCCLIN. O aplicativo precisa ter acesso às permissões do WhatsApp para as contas a serem conectadas. Use um número de teste ou um número da clínica já registrado na Cloud API para o primeiro piloto. O fluxo atual vincula um número da conta autorizada e inscreve o aplicativo no webhook.
2. No Supabase, configure os segredos `META_APP_ID`, `META_WHATSAPP_CONFIG_ID`, `META_APP_SECRET`, `META_PLATFORM_WABA_ID`, `META_PLATFORM_PHONE_ID` e `CLINIC_WHATSAPP_ENCRYPTION_KEY`. A chave de criptografia deve ter 32 bytes aleatórios codificados em Base64 e permanecer no servidor. `META_GRAPH_VERSION` é opcional e o valor padrão é `v26.0`. Inclua a origem HTTPS do front em `APP_ORIGINS`. Mantenha o callback existente da função `whatsapp-webhook` com `WHATSAPP_VERIFY_TOKEN` e o campo `messages`.
3. Adicione `NEXT_PUBLIC_CLINIC_WHATSAPP_SIGNUP=true` ao build do Render de teste. A integração só mostra a opção de conectar quando a configuração pública e a configuração do servidor estão disponíveis.
4. Vincule a conta piloto. Todas as conexões novas são criadas em modo de teste. Em **Atendimento → Mensagens → Conversas**, uma entrada do webhook pode ser lida e respondida em simulação. Na regra **Confirmação de consulta**, prepare o modelo de teste e simule com uma consulta pendente no período configurado e um paciente fictício com a autorização de WhatsApp marcada. O histórico identifica cada resposta e lembrete simulados.

## Ativar depois da homologação

- Para uma conexão autorizada para produção, configure o segredo `CLINIC_WHATSAPP_LIVE_SEND=true` e altere `dry_run` para `false` apenas na conexão aprovada para uso real. Testes gravados em simulação têm identificadores próprios e não contam como envios reais.
- Em **Automações → Confirmação de consulta**, defina o texto e a antecedência, habilite a regra e envie o modelo para análise. Mudanças no texto geram outro modelo. O trabalhador confirma a aprovação do texto vigente na Meta antes de disparar o lembrete.
- Crie um agendamento no Supabase para executar a ação `run-reminders` da função `clinic-whatsapp` com um segredo dedicado e de alta entropia em `CLINIC_WHATSAPP_WORKER_SECRET`. Envie o segredo como `Authorization: Bearer …` e use um intervalo de 15 minutos. O processamento começa às 8h e termina antes das 20h no fuso configurado por `CLINIC_WHATSAPP_TIMEZONE`, cujo padrão é `America/Sao_Paulo`.
- O histórico registra os envios com status indefinido para conferência. A integração evita repetir uma chamada de envio quando o resultado da requisição à Meta é ambíguo.

O primeiro piloto cobre texto. O histórico mostra uma indicação quando chega uma mensagem que não é de texto.

## Datas comemorativas

O job docclin-seasonal consulta a função clinic-whatsapp a cada cinco minutos. Cadastre no Vault docclin_seasonal_url com a URL HTTPS da função no projeto correspondente. A migração cria a credencial privada do job. A rotina de aniversário continua separada nas automações de atendimento.

O envio exige automaticSend, paciente ativo, whatsappCampaignOptIn e modelo de marketing aprovado. A opção antiga de preparação não ativa envios. Entre 8h e 20h no fuso configurado, a rotina seleciona até 40 telefones novos por campanha por execução. A chave inclui data da comemoração, campanha e telefone por empresa. Falhas registradas exigem análise antes de qualquer reenvio. O modo de teste grava simulações separadamente. Simular campanha usa apenas um contato fictício, mesmo com o card pausado, sem depender de data ou horário.
