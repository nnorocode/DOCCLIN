# Ligar o login com Google, Microsoft e Apple

O sistema já tem o código. Cada botão passa a funcionar quando o provedor é ligado no Supabase; até lá, avisa que está indisponível.
As chaves são coladas direto no painel do Supabase. Não envie chaves por conversa, e-mail ou repositório.

**Endereço de retorno, igual nos três:** `https://kithdxefozcokhvvckww.supabase.co/auth/v1/callback`

## Antes de tudo, no Supabase
1. Abra o projeto DOCCLIN em Authentication, URL Configuration.
2. Confira se `https://docclin.nnorocode.com/entrar` está em Redirect URLs.

## Google
1. Em https://console.cloud.google.com crie um projeto "DOCCLIN" e abra Google Auth Platform.
2. Preencha Branding (nome, logo, e-mail de suporte), em Audience escolha External e publique o app.
3. Em Data Access, inclua `openid`, `userinfo.email` e `userinfo.profile`.
4. Em Clients, crie um cliente "Web application" com a origem `https://docclin.nnorocode.com` e o endereço de retorno acima.
5. No Supabase, em Authentication, Providers, Google: ligue e cole o Client ID e o Client Secret.

## Microsoft (Outlook e Hotmail)
1. Em https://portal.azure.com abra Microsoft Entra ID, App registrations, New registration.
2. Escolha a opção que aceita contas de qualquer organização e contas pessoais Microsoft.
3. Em Redirect URI, tipo Web, use o endereço de retorno acima.
4. Em Certificates & secrets, crie um segredo e copie a coluna Value. Anote a validade.
5. Em Manifest, inclua a informação opcional `xms_edov` recomendada pelo Supabase, que confirma se o e-mail é verificado.
6. No Supabase, em Providers, Azure: ligue, cole o Application (client) ID e o segredo e deixe Azure Tenant URL vazio.

## Apple
Exige conta paga no Apple Developer. O segredo precisa ser gerado de novo a cada 6 meses, senão o botão para de funcionar.
1. Em https://developer.apple.com/account crie um App ID com Sign in with Apple.
2. Crie um Services ID com o domínio `kithdxefozcokhvvckww.supabase.co` e o endereço de retorno acima.
3. Em Keys, crie a chave de Sign in with Apple e guarde o arquivo `.p8`.
4. Gere o segredo na ferramenta da página https://supabase.com/docs/guides/auth/social-login/auth-apple (não funciona no Safari).
5. No Supabase, em Providers, Apple: ligue e cole o Services ID e o segredo.

## Proteção contra robôs (Cloudflare Turnstile)

1. Em https://dash.cloudflare.com/?to=/:account/turnstile, crie um widget para `docclin.nnorocode.com`.
2. No Render, adicione `NEXT_PUBLIC_TURNSTILE_SITE_KEY` com a chave do site e publique de novo.
3. Só depois, no Supabase, em Authentication, Attack Protection, ative o CAPTCHA, escolha Turnstile e cole a chave secreta.

Se o passo 3 vier antes do 2, ninguém consegue entrar.
