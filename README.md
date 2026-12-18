# Transbordo · Grupo AA Alternativa

PWA (celular) + painel web para o transbordo: identificar a caçamba, informar depois o que o resíduo virou, e registrar a saída de material (só quantidade, sem valores).

## O que o sistema faz
- **Identificar caçamba:** nº, tipo de resíduo, descrição, quantidade (kg) e origem (opcional).
- **Triagem:** o operador informa quanto virou de papel/papelão, plástico, metal, outras embalagens, rejeito e perigosos (só tipo e quantidade) e como foi triado. Pode salvar parcial e concluir depois. O app mostra na hora o **triado, o que falta informar e o %**.
- **Saída:** reciclável (por material), rejeito ou perigoso, com destino, placa (opcional) e quantidade. Mostra o **disponível no pátio** (triado − saídas) e avisa se a saída passa do disponível.
- **Turno:** equipe presente por função (de 14), checklist de EPI e ocorrências/pendências.
- **Painel da gestão:** registrado x triado, falta triar, para onde foi o resíduo, estoque, gráfico de 14 dias, tabela de caçambas, ocorrências, equipe/EPI e **exportação CSV**.

## Acesso
Dois PINs, definidos por variável de ambiente: `OPERADOR_PIN` (início, caçambas, saída, turno) e `GESTAO_PIN` (tudo, mais painel, exportação e exclusões). Quem entra informa o nome, que fica registrado nos lançamentos.

## Publicar no EasyPanel
1. Suba esta pasta para um repositório no GitHub.
2. No EasyPanel, crie um serviço **PostgreSQL** (ou use um existente) e um banco `transbordo`.
3. Crie um serviço **App** apontando para o repositório (build por Dockerfile, porta 3000).
4. Cadastre as variáveis (veja `.env.example`): `DATABASE_URL`, `SESSION_SECRET` (32+ caracteres), `OPERADOR_PIN`, `GESTAO_PIN`.
5. Aponte o domínio e ative HTTPS. As tabelas são criadas sozinhas no primeiro início.

No celular, abra o endereço e use "Adicionar à tela inicial" para instalar como app.

## Rodar local
```
npm install
cp .env.example .env   # ajuste e exporte as variáveis
npm start
npm test               # teste de fumaça (precisa de um Postgres vazio em DATABASE_URL; APAGA as tabelas)
```

## Decisões assumidas (fáceis de mudar)
- Unidade única: **kg**.
- Nº da caçamba é **digitado** pelo operador e não pode repetir.
- Saída acima do disponível pede confirmação (não bloqueia).
- Triagem pode ficar parcial por mais de um dia.
- Sem valores/preços de venda nesta fase.
