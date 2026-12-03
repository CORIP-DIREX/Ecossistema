"""Coleta: baixa a aba `Consolidado` como CSV (uma requisição) e grava em cache.

Uma única requisição = uma foto consistente da aba. A planilha é SOMENTE LEITURA.
"""
import random
import time

from prefect import task

from src import config

ESPERAS_S = (5, 10, 20, 40, 60)  # falhas passageiras do Google: ~2,5 min antes de desistir
CODIGOS_TRANSITORIOS = {408, 429, 500, 502, 503, 504}
TIMEOUT_S = 120


class ErroColeta(RuntimeError):
    """Falha de coleta com mensagem pronta para o usuário."""


def _eh_transitorio(erro: BaseException) -> bool:
    import requests

    if isinstance(erro, requests.exceptions.HTTPError):
        return erro.response is not None and erro.response.status_code in CODIGOS_TRANSITORIOS
    return isinstance(erro, (requests.exceptions.ConnectionError, requests.exceptions.Timeout,
                             requests.exceptions.ChunkedEncodingError, ConnectionError, TimeoutError))


def _com_retry(funcao, descricao: str, esperas=ESPERAS_S, dormir=time.sleep):
    """Executa `funcao()`; em falha passageira espera e tenta de novo. Outros erros sobem na hora."""
    for tentativa in range(len(esperas) + 1):
        try:
            return funcao()
        except Exception as erro:
            if not _eh_transitorio(erro) or tentativa == len(esperas):
                raise
            espera = esperas[tentativa] * random.uniform(0.8, 1.2)
            print(f"Aviso: falha passageira em '{descricao}' ({type(erro).__name__}); "
                  f"tentativa {tentativa + 1}/{len(esperas) + 1}, nova em {espera:.0f}s.")
            dormir(espera)


def _baixar_csv() -> bytes:
    """Exporta a aba como CSV com a conta de serviço (escopo só de leitura)."""
    from google.auth.transport.requests import AuthorizedSession
    from google.oauth2.service_account import Credentials

    if not config.CAMINHO_CREDENCIAIS.exists():
        raise ErroColeta(f"Credenciais não encontradas em {config.CAMINHO_CREDENCIAIS}. Coloque o JSON "
                         "da conta de serviço nesse caminho ou defina CAMINHO_CREDENCIAIS.")
    credenciais = Credentials.from_service_account_file(
        str(config.CAMINHO_CREDENCIAIS), scopes=["https://www.googleapis.com/auth/drive.readonly"])

    def _requisitar():
        resposta = sessao.get(config.URL_EXPORTACAO.format(id=config.SPREADSHEET_ID),
                              params={"format": "csv", "gid": config.GID_CONSOLIDADO},
                              timeout=(20, TIMEOUT_S))
        resposta.raise_for_status()
        tipo = resposta.headers.get("content-type", "")
        if not tipo.startswith("text/csv"):  # página de login/erro vem em HTML com HTTP 200
            raise ErroColeta(f"A exportação não devolveu CSV (content-type: {tipo or 'ausente'}). "
                             "Verifique se a planilha está compartilhada com a conta de serviço.")
        return resposta.content

    with AuthorizedSession(credenciais) as sessao:
        return _com_retry(_requisitar, "baixar CSV da planilha")


@task(name="Baixar aba Consolidado (CSV)", log_prints=True, retries=1, retry_delay_seconds=120)
def baixar_csv(do_cache: bool = False) -> str:
    """Devolve o texto do CSV. Com `do_cache`, reusa cache/consolidado.csv sem chamar o Google."""
    if do_cache:
        if not config.ARQUIVO_CSV.exists():
            raise ErroColeta("Cache inexistente: rode uma vez sem --do-cache.")
        print(f"Usando cache {config.ARQUIVO_CSV}.")
        return config.ARQUIVO_CSV.read_bytes().decode("utf-8-sig")
    t0 = time.time()
    conteudo = _baixar_csv()
    print(f"CSV baixado: {len(conteudo) / 1e6:.1f} MB em {time.time() - t0:.1f}s.")
    config.PASTA_CACHE.mkdir(exist_ok=True)
    tmp = config.ARQUIVO_CSV.with_suffix(".tmp")
    tmp.write_bytes(conteudo)
    tmp.replace(config.ARQUIVO_CSV)
    return conteudo.decode("utf-8-sig")
