"""Configuração central: planilha, caminhos e regras do cálculo."""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

# --- Google Sheets (somente leitura) --- #
# Mesma planilha do dashboard_consolidado ("Consolidado Redes Sociais - Simplificado").
SPREADSHEET_ID = os.getenv("SPREADSHEET_ID", "1nucAY1rCnKG-lYPMhxRFJQm7U4GV4JrtFntameyFepE")
GID_CONSOLIDADO = os.getenv("GID_CONSOLIDADO", "1568822592")  # `gid` da aba Consolidado
URL_EXPORTACAO = "https://docs.google.com/spreadsheets/d/{id}/export"
# JSON da conta de serviço (nunca versionar). Pode apontar para outro caminho por variável de ambiente.
CAMINHO_CREDENCIAIS = Path(os.getenv("CAMINHO_CREDENCIAIS", BASE_DIR / "src" / "credentials.json"))

# --- Cache (gitignored) --- #
PASTA_CACHE = BASE_DIR / "cache"
ARQUIVO_CSV = PASTA_CACHE / "consolidado.csv"

# --- Saída (versionada e publicada no GitHub Pages) --- #
PASTA_SITE = BASE_DIR / "docs"
PASTA_DADOS = PASTA_SITE / "dados"
PASTA_PARTICOES = PASTA_DADOS / "publicacoes"
VERSAO_ESQUEMA = 1

# --- Colunas lidas da aba (nomes EXATOS da origem) --- #
COLUNAS_OBRIGATORIAS = ["Post - Link", "01 - Data", "02 - Rede"]
COLUNAS_TEXTO = ["02 - Rede", "Rede Local Post", "Post - Link", "Post - Descrição",
                 "Prop 1 - Ident.", "Prop 2 - Ident."]
COLUNA_INTERACOES = "Mtrc/Calc - Interações"  # já vem calculada pela planilha

# Repercussão Composta: campo calculado no Looker Studio (na planilha as colunas equivalentes
# estão com cabeçalho `#REF!` e só ~7% preenchidas). Pesos conferidos contra o Looker e contra
# as linhas preenchidas da planilha (erro 0). Componente vazio conta como 0; tudo vazio -> null.
PESOS_REPERCUSSAO = {
    "Mtrc - Alcance": 0.0125,
    "Mtrc - Curtidas": 0.025,
    "Mtrc - Comentários": 0.125,
    "Mtrc - Compartilhar": 0.0875,
}

# Ordem das colunas em cada linha dos JSONs publicados (contrato com docs/assets/app.js).
COLUNAS_SAIDA = [
    "data", "rede", "rede_local", "link", "descricao", "prop1", "prop2",
    "alcance", "interacoes", "repercussao_composta",
]

# Colunas de proposição em que o valor "Múltiplos" (post ligado a várias proposições) é descartado -> null.
COLUNAS_SEM_MULTIPLOS = ["Prop 1 - Ident.", "Prop 2 - Ident."]

LIMITE_DATAS_INVALIDAS = 0.05  # acima de 5% das linhas com data ilegível, a transformação falha
