# Extração Dados Redes Sociais - Ecossistema

Réplica leve, para exportação, da tabela do Looker Studio "Extração Dados Redes Sociais - Ecossistema". Mesma arquitetura do `../dashboard_consolidado`: um flow Prefect baixa a aba `Consolidado` da planilha **Consolidado Redes Sociais - Simplificado** como CSV, grava JSONs em `docs/dados/` e publica via `git push`. O site estático em `docs/` (GitHub Pages, branch `main`, pasta `/docs`) é HTML + CSS + JS puro, sem build.

## Fluxo (`main.py`, flow `atualizar_extracao`)

1. `src/coleta.py`: uma requisição `/export?format=csv&gid=` com a conta de serviço (somente leitura), com retries. Grava `cache/consolidado.csv`.
2. `src/transformacao.py`: transformação mínima (ver abaixo). Descarta só as linhas de preenchimento (sem link, data e rede). **Não deduplica**: espelha a planilha linha a linha.
3. `src/carga.py`: `docs/dados/manifest.json` + `docs/dados/publicacoes/AAAA-MM.json` (+ `sem-data.json`), com escrita atômica. Remove partições que deixaram de existir.
4. `src/publicacao.py`: commit só de `docs/dados/`, `pull --rebase --autostash`, `push`.

## Dados: crus ou calculados?

| Coluna na tela | Origem na planilha | Tratamento |
|---|---|---|
| 01 - Data | `01 - Data`, por extenso (`11 de dezembro de 2024`) | → ISO `2024-12-11` (filtro de período) |
| 02 - Rede, Rede Local Post, Post - Link, Post - Descrição | mesmas colunas | crus |
| Prop 1 - Ident., Prop 2 - Ident. | mesmas colunas | crus (vazio → `null`); o valor **`Múltiplos` é descartado → `null`** (pedido da equipe; `config.COLUNAS_SEM_MULTIPLOS`) |
| Mtrc - Alcance | `Mtrc - Alcance` | cru (número) |
| Mtrc/Calc - Interações | `Mtrc/Calc - Interações` | a planilha já calcula; **vazio ou `null` vira 0** (pedido da equipe) |
| Repercussão Composta | **não existe pronta** | calculada no pipeline |

**Repercussão Composta** é um campo calculado do Looker. Na planilha as colunas equivalentes têm cabeçalho `#REF!` e só ~7% das linhas preenchidas. Fórmula conferida contra o Looker e contra essas linhas (erro 0):

`0,0125 × Alcance + 0,025 × Curtidas + 0,125 × Comentários + 0,0875 × Compartilhar`

Os pesos ficam em `config.PESOS_REPERCUSSAO`. Componente vazio conta como 0; todos vazios → `null`.

Célula vazia é `null`, nunca 0 (única exceção: Interações). Na tela aparece "null", como no Looker; no XLSX exportado sai célula vazia.

## Front (`docs/`)

- `index.html`, `assets/app.css`, `assets/app.js`, `assets/xlsx.js`: editados à mão, sem dependências.
- **Cores**: paleta do `../dashboard_consolidado` (variáveis em `:root` de `app.css`): azul-petróleo `#07333a`, menta `#35cda4`, `#d7e6e8`, fundo `#f2f8f8`, linhas `#b7cdd0`.
- **Filtro de período** (formato do Looker): o botão "Selecionar período" abre um popup com menu de períodos prontos (Personalizado, Hoje, Ontem, 7/30/90 dias, Este mês, Mês passado, Este ano, 12 meses, Todo o período), dois calendários (Data inicial/final, com mês e ano selecionáveis) e Cancelar/Aplicar. Só Aplicar muda a tabela. Padrão ao abrir: mês atual (dia 1 até hoje).
- Lê `manifest.json` e baixa só os meses do período escolhido ("Todo o período" baixa tudo, ~29 MB, ou ~8 MB com o gzip do Pages).
- Tabela ordenável (padrão: Repercussão Composta decrescente, vazios no fim), 20 linhas por página, "Total geral" sobre o período inteiro.
- **Exportar XLSX** (`assets/xlsx.js` + `montarDownload` em `assets/app.js`): gerado no navegador, sem biblioteca (ZIP + Open XML, compactado com `CompressionStream`). Segue o **modelo da equipe** (planilha "Ecossistema_Tabela"), conferido linha a linha na semana 30/11–06/12/2026 (237 linhas, somas iguais):
  - 9 colunas, **sem `Rede Local Post`**: 01 - Data, 02 - Rede, Post - Link, Post - Descrição, Prop 1 - Ident., Prop 2 - Ident., Mtrc - Alcance, Mtrc/Calc - Interações, Repercussão Composta;
  - só as redes **Facebook, Instagram, Rede X, Threads, TikTok e YouTube** (`REDES_NO_DOWNLOAD`), sem **Stories do Instagram** (link que começa com número, como `18227207125168375` ou `1,79259E+16`);
  - **só posts com Prop 1 ou Prop 2** (isso também tira as linhas de controle com data no lugar do link);
  - o mesmo post repetido (rede + link) vira **uma linha com Alcance, Interações e Repercussão somados**;
  - data como **texto** (`2 de dez. de 2026`); proposição vazia sai como `null`; número vazio fica em branco;
  - ordem **decrescente de Repercussão Composta** (vazios no fim).
  A tela mostra **só posts com Prop 1 ou Prop 2** (filtro em `aplicarPeriodo`), mas mantém todas as redes, os Stories, as linhas repetidas e a coluna `Rede Local Post`. Texto vai como string inline, então `=...` nunca vira fórmula.
- Contrato: cada linha é um array na ordem de `manifest.colunas` (`config.COLUNAS_SAIDA`). Mudou a ordem, muda o `app.js` junto.
- Monta o DOM com `textContent` (sem `innerHTML`); links só `http(s)`.

## Comandos

```powershell
python -m venv .venv; .\.venv\Scripts\Activate.ps1; pip install -r requirements.txt
python main.py --sem-publicar              # teste local (padrão ao testar)
python main.py --sem-publicar --do-cache   # reusa cache/consolidado.csv
python main.py                             # coleta, gera e publica (commit + push)
python main.py --agendar                   # todo dia às 11:30 (America/Sao_Paulo)
python -m http.server 8766 -d docs         # abrir o site (fetch não funciona em file://)
python -m pytest tests
```

## Cuidados

- Credenciais: `src/credentials.json` (gitignored) ou a variável `CAMINHO_CREDENCIAIS`. Nunca versionar nem imprimir.
- A planilha é somente leitura. Mudou o cabeçalho? A transformação falha com a lista de colunas faltantes; ajuste `src/config.py`.
- `python main.py` sem `--sem-publicar` faz push de verdade.
- Python em português; funções internas com `_`; cada etapa é uma `@task`.
