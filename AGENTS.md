# DOCCLIN: regras para Codex e Claude Code

Leia este arquivo e `docs/QUADRO.md` antes de começar. O quadro diz quem está em cada tarefa.

## Como trabalhamos

1. **Uma tarefa por vez, por fluxo completo.** Ao começar, abra o PR como rascunho e liste na descrição os arquivos que vai mexer. Esse rascunho é a reserva. Antes de editar, veja os PRs abertos: se o arquivo estiver reservado pelo outro, comente lá e pegue outra tarefa enquanto espera.
   Arquivos que pedem mais cuidado: `app/inicio/page.tsx`, `app/laboratorio/page.tsx`, `app/globals.css`, `lib/operational-data.ts`, `tests/full-database-fixture.mjs` e `supabase/migrations/`.
2. **PR pequeno, um assunto.** Parta da branch `integracao` e volte para ela. Se depender de um PR aberto, parta da branch dele e diga isso na descrição. Nunca faça push em `codex/render-homologacao`: o Render publica sozinho. Quem leva `integracao` para lá é a Carol, ou quem ela autorizar naquele momento.
3. **Quem fez não aprova.** Exceção decidida pela Carol em 30/12/2026: enquanto o Codex estiver sem créditos, o Claude revisa o próprio trabalho. O outro agente revisa, roda os testes na branch e tenta quebrar a mudança. Como os dois podem usar a mesma conta do GitHub, a revisão é um comentário que começa com `Revisão do Codex` ou `Revisão do Claude`, traz o commit revisado e termina em `Aprovado` ou `Precisa mudar`. Quem fez responde a cada ponto com a correção ou o motivo. Commit novo pede nova conferência. O PR só entra em `integracao` com essa revisão e o ok da Carol.
4. **Falha vira teste primeiro.** Escreva o teste que falha, veja falhar, corrija, veja passar.
5. **Recados ficam no PR ou no quadro**, com: o que mudou, como reproduzir, o que não foi testado e o que o outro precisa conferir.

## Pronto quer dizer

- `pnpm exec tsc --noEmit` e `pnpm test` passam.
- Mudou dado que outra tela usa? Existe teste em `tests/cross-screen-*.test.mjs` que confere origem e destino.
- Mudou permissão ou gravação? Testado com Diretor, Administrador, Dentista e Recepcionista.
- Revisão do outro agente feita. O que só dá para ver no ambiente publicado fica anotado como pendente, não como testado.

## Testes entre telas

`tests/full-database-fixture.mjs` aplica todas as migrações, em ordem, e cria os quatro perfis pelo convite real. Use-a para qualquer fluxo que grave no banco. `tests/database-fixture.mjs` para em 11/12/2026 e não enxerga gatilhos, limites e permissões posteriores.

`pnpm test:telas` abre o sistema no navegador, com cada perfil, sobre esse mesmo banco local e só com dados fictícios. Precisa do Chromium do Playwright instalado. `tests/telas/dados.mjs` tem os cadastros de exemplo. Não cobre anexos, envio de mensagens nem as funções do Supabase.

## Limites

- Só dados sintéticos. Não abra arquivos de ambiente, credenciais ou dados reais.
- Sem migração remota, mensagem externa, cobrança ou consumo de IA sem o ok da Carol.
- Migração já aplicada não se edita. Crie outra, com data posterior.
- Não amplie permissões para um teste passar.
- Preserve fontes, layout e componentes.
