"""Carga: grava `docs/dados/` particionado por mês (o front baixa só os meses do período).

  manifest.json              versão, gerado_em, dados_ate, colunas, lista de partições
  publicacoes/AAAA-MM.json   linhas do mês (arrays na ordem de `colunas`)
  publicacoes/sem-data.json  linhas sem data (aparecem só em "Todo o período")
"""
import json
from collections import defaultdict
from datetime import datetime
from pathlib import Path

from prefect import task

from src import config

SEM_DATA = "sem-data"


def _gravar_json(caminho: Path, objeto) -> int:
    """Escrita atômica (.tmp + replace). Devolve o tamanho em bytes."""
    caminho.parent.mkdir(parents=True, exist_ok=True)
    conteudo = json.dumps(objeto, ensure_ascii=False, separators=(",", ":"))
    tmp = caminho.with_suffix(".tmp")
    tmp.write_text(conteudo, encoding="utf-8")
    tmp.replace(caminho)
    return len(conteudo.encode("utf-8"))


def _particionar(linhas: list[list]) -> dict[str, list[list]]:
    particoes: dict[str, list[list]] = defaultdict(list)
    for linha in linhas:
        particoes[linha[0][:7] if linha[0] else SEM_DATA].append(linha)
    return particoes


@task(name="Gravar JSONs do dashboard", log_prints=True)
def gravar_dados(linhas: list[list]) -> dict:
    particoes = _particionar(linhas)
    lista = []
    for chave in sorted(particoes):
        registros = sorted(particoes[chave], key=lambda l: l[0] or "", reverse=True)
        arquivo = f"publicacoes/{chave}.json"
        tamanho = _gravar_json(config.PASTA_DADOS / arquivo, registros)
        lista.append({"id": chave, "arquivo": arquivo, "linhas": len(registros), "bytes": tamanho})

    # remove partições antigas que deixaram de existir (ex.: mês sem dados após correção)
    validos = {Path(p["arquivo"]).name for p in lista}
    for antigo in config.PASTA_PARTICOES.glob("*.json"):
        if antigo.name not in validos:
            antigo.unlink()

    datas = [l[0] for l in linhas if l[0]]
    manifest = {
        "versao": config.VERSAO_ESQUEMA,
        "gerado_em": datetime.now().isoformat(timespec="seconds"),
        "dados_desde": min(datas) if datas else None,
        "dados_ate": max(datas) if datas else None,
        "total_linhas": len(linhas),
        "colunas": config.COLUNAS_SAIDA,
        "pesos_repercussao": config.PESOS_REPERCUSSAO,
        "particoes": lista,
    }
    _gravar_json(config.PASTA_DADOS / "manifest.json", manifest)
    total = sum(p["bytes"] for p in lista)
    maior = max(lista, key=lambda p: p["bytes"])
    print(f"{len(lista)} partições, {total / 1e6:.1f} MB no total; maior: {maior['id']} "
          f"({maior['bytes'] / 1e6:.1f} MB). Dados até {manifest['dados_ate']}.")
    return manifest
