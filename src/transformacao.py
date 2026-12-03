"""Transformação mínima: os dados são crus, exceto cinco pontos.

1. `01 - Data` vem por extenso (`11 de dezembro de 2024`) -> ISO `2024-12-11` (filtro de período).
2. Números podem vir formatados em pt-BR (`17.500,00`) -> número.
3. `Repercussão Composta` não existe pronta na planilha -> calculada com `config.PESOS_REPERCUSSAO`.
4. `Mtrc/Calc - Interações` vazia ou `null` -> 0 (pedido da equipe; as demais colunas seguem `null`).
5. `Prop 1/2 - Ident.` com o valor `Múltiplos` -> `null` (pedido da equipe).

O resto (rede, links, descrição, proposições, alcance, interações) passa como está.
Célula vazia vira `None` (null no JSON), nunca 0, salvo Interações (ponto 4). Não deduplica: espelha a planilha linha a linha.
"""
import csv
import io
import re
import unicodedata

from prefect import task

from src import config

MESES = {m: i for i, m in enumerate(
    ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho",
     "agosto", "setembro", "outubro", "novembro", "dezembro"], start=1)}
_RE_DATA_EXTENSO = re.compile(r"(\d{1,2}) de ([a-zç]+)\.? de (\d{4})")
_RE_DATA_BR = re.compile(r"(\d{1,2})/(\d{1,2})/(\d{4})")
_RE_MILHAR = re.compile(r"-?\d{1,3}(\.\d{3})+")


class ErroTransformacao(ValueError):
    """Dados fora do esperado; mensagem pronta para o usuário."""


# ------------------------------ funções puras ------------------------------ #
def _texto(valor: str) -> str | None:
    valor = (valor or "").strip()
    return valor or None


def _sem_acento(texto: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", texto) if unicodedata.category(c) != "Mn")


def _ident_proposicao(valor: str) -> str | None:
    """Texto da coluna de proposição; `Múltiplos` (em qualquer caixa/acento) vira None."""
    texto = _texto(valor)
    if texto is not None and _sem_acento(texto).casefold() == "multiplos":
        return None
    return texto


def _data_iso(valor: str) -> str | None:
    """`11 de dezembro de 2024` ou `11/12/2024` -> `2024-12-11`. Ilegível -> None."""
    valor = (valor or "").strip().lower()
    if m := _RE_DATA_EXTENSO.fullmatch(valor):
        mes = MESES.get(m[2]) or next((n for nome, n in MESES.items() if nome.startswith(m[2])), None)
        dia, ano = int(m[1]), int(m[3])
    elif m := _RE_DATA_BR.fullmatch(valor):
        dia, mes, ano = int(m[1]), int(m[2]), int(m[3])
    else:
        return None
    if not mes or not 1 <= dia <= 31 or not 1 <= mes <= 12:
        return None
    return f"{ano:04d}-{mes:02d}-{dia:02d}"


def _numero(valor: str) -> int | float | None:
    """`1400000`, `1.400.000`, `17.500,00`, `2104,1` -> número. Vazio/ilegível -> None."""
    valor = (valor or "").strip().replace("%", "").replace(" ", "")
    if not valor:
        return None
    if "," in valor:
        valor = valor.replace(".", "").replace(",", ".")
    elif _RE_MILHAR.fullmatch(valor):
        valor = valor.replace(".", "")
    try:
        numero = float(valor)
    except ValueError:
        return None
    return int(numero) if numero.is_integer() else numero


def _numero_ou_zero(valor: str) -> int | float:
    """Como `_numero`, mas vazio ou ilegível vira 0 (usado só em `Mtrc/Calc - Interações`)."""
    numero = _numero(valor)
    return 0 if numero is None else numero


def _repercussao_composta(componentes: dict[str, int | float | None]) -> float | None:
    """Soma ponderada; componente vazio conta 0. Todos vazios -> None."""
    if all(componentes.get(c) is None for c in config.PESOS_REPERCUSSAO):
        return None
    total = sum((componentes.get(c) or 0) * peso for c, peso in config.PESOS_REPERCUSSAO.items())
    return round(total, 4)


def _indices(cabecalho: list[str]) -> dict[str, int]:
    """Nome -> índice (primeira ocorrência). Falha se faltar coluna necessária."""
    necessarias = set(config.COLUNAS_OBRIGATORIAS + config.COLUNAS_TEXTO
                      + [config.COLUNA_INTERACOES, *config.PESOS_REPERCUSSAO])
    indices: dict[str, int] = {}
    for i, nome in enumerate(cabecalho):
        nome = nome.strip()
        if nome in necessarias and nome not in indices:
            indices[nome] = i
    faltando = sorted(necessarias - indices.keys())
    if faltando:
        raise ErroTransformacao(f"Cabeçalho da aba mudou: faltam as colunas {faltando}. "
                                "Ajuste src/config.py antes de seguir.")
    return indices


def transformar_csv(texto: str) -> list[list]:
    """CSV da aba -> linhas na ordem de `config.COLUNAS_SAIDA`."""
    leitor = csv.reader(io.StringIO(texto, newline=""), strict=True)
    try:
        cabecalho = next(leitor)
    except StopIteration:
        raise ErroTransformacao("O CSV veio vazio.") from None
    idx = _indices(cabecalho)
    linhas, datas_invalidas = [], []
    for numero, reg in enumerate(leitor, start=2):
        if len(reg) != len(cabecalho):
            raise ErroTransformacao(f"CSV incompleto: linha {numero} tem {len(reg)} colunas, "
                                    f"esperadas {len(cabecalho)}.")
        valor = lambda col: reg[idx[col]]  # noqa: E731
        if not any(valor(c).strip() for c in config.COLUNAS_OBRIGATORIAS):
            continue  # linha de preenchimento (fórmulas arrastadas até o fim da grade)
        data_bruta = valor("01 - Data")
        data = _data_iso(data_bruta)
        if data is None and data_bruta.strip():
            datas_invalidas.append((numero, data_bruta))
        componentes = {c: _numero(valor(c)) for c in config.PESOS_REPERCUSSAO}
        linhas.append([
            data,
            *((_ident_proposicao if c in config.COLUNAS_SEM_MULTIPLOS else _texto)(valor(c))
              for c in config.COLUNAS_TEXTO),
            componentes["Mtrc - Alcance"],
            _numero_ou_zero(valor(config.COLUNA_INTERACOES)),  # regra da equipe: vazio/null = 0
            _repercussao_composta(componentes),
        ])
    if not linhas:
        raise ErroTransformacao("A aba não retornou nenhuma linha de dados.")
    if len(datas_invalidas) > config.LIMITE_DATAS_INVALIDAS * len(linhas):
        raise ErroTransformacao(f"{len(datas_invalidas)} datas ilegíveis (ex.: {datas_invalidas[:3]}). "
                                "O formato da coluna `01 - Data` mudou?")
    if datas_invalidas:
        print(f"Aviso: {len(datas_invalidas)} datas ilegíveis, ex.: {datas_invalidas[:3]}")
    return linhas


@task(name="Transformar dados", log_prints=True)
def transformar(texto: str) -> list[list]:
    linhas = transformar_csv(texto)
    sem_data = sum(1 for l in linhas if l[0] is None)
    print(f"{len(linhas)} linhas ({sem_data} sem data).")
    return linhas
