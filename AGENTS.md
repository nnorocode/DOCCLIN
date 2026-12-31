# DOCCLIN: regras para Codex e Claude Code

Leia este arquivo e `docs/QUADRO.md` antes de começar. O quadro diz quem está em cada tarefa.

## Como trabalhamos

1. **Uma tarefa por vez, por fluxo completo.** Antes de editar, marque no quadro o responsável e os arquivos. Não edite arquivo reservado pelo outro; combine no PR dele.
2. **PR pequeno, um assunto.** Parta da branch `integracao` e volte para ela. Nunca faça push em `codex/render-homologacao`: o Render publica sozinho. Quem leva `integracao` para lá é a Carol, ou quem ela autorizar naquele momento.
3. **Quem fez não aprova.** O outro agente revisa, roda os testes na branch e tenta quebrar a mudança. O PR só entra com essa revisão.
4. **Falha vira teste primeiro.** Escreva o teste que falha, veja falhar, corrija, veja passar.
5. **Recados ficam no PR ou no quadro**, com: o que mudou, como reproduzir, o que não foi testado e o que o outro precisa conferir.

## Pronto quer dizer

- `pnpm exec tsc --noEmit` e `pnpm test` passam.
- Mudou dado que outra tela usa? Existe teste em `tests/cross-screen-*.test.mjs` que confere origem e destino.
- Mudou permissão ou gravação? Testado com Diretor, Administrador, Dentista e Recepcionista.
- Revisão do outro agente feita. O que só dá para ver no ambiente publicado fica anotado como pendente, não como testado.

## Testes entre telas

`tests/full-database-fixture.mjs` aplica todas as migrações, em ordem, e cria os quatro perfis pelo convite real. Use-a para qualquer fluxo que grave no banco. `tests/database-fixture.mjs` para em 11/12/2026 e não enxerga gatilhos, limites e permissões posteriores.

## Limites

- Só dados sintéticos. Não abra arquivos de ambiente, credenciais ou dados reais.
- Sem migração remota, mensagem externa, cobrança ou consumo de IA sem o ok da Carol.
- Migração já aplicada não se edita. Crie outra, com data posterior.
- Não amplie permissões para um teste passar.
- Preserve fontes, layout e componentes.
