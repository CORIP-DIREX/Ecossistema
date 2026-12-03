"""Flow: CSV do Google Sheets -> transformação mínima -> JSONs em docs/dados -> git push (GitHub Pages).

  python main.py --sem-publicar              teste local (padrão ao testar)
  python main.py --sem-publicar --do-cache   reusa cache/consolidado.csv, sem chamar o Google
  python main.py                             coleta, gera e publica (commit + push)
  python main.py --agendar                   roda todo dia às 11:30 (America/Sao_Paulo)
"""
import argparse

from prefect import flow
from prefect.schedules import Cron

from src.carga import gravar_dados
from src.coleta import baixar_csv
from src.publicacao import publicar_dados_git
from src.transformacao import transformar

CRON_DIARIO = Cron("30 11 * * *", timezone="America/Sao_Paulo")


@flow(name="Atualizar Extração Dados Redes Sociais", log_prints=True)
def atualizar_extracao(publicar: bool = True, do_cache: bool = False) -> dict:
    texto = baixar_csv(do_cache=do_cache)
    linhas = transformar(texto)
    manifest = gravar_dados(linhas)
    if publicar:
        publicar_dados_git()
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--agendar", action="store_true", help="roda todo dia às 11:30 (Brasília)")
    parser.add_argument("--sem-publicar", action="store_true", help="não faz commit/push")
    parser.add_argument("--do-cache", action="store_true", help="usa cache/consolidado.csv")
    args = parser.parse_args()

    if args.agendar:
        atualizar_extracao.serve(name="extracao-diaria-1130", schedule=CRON_DIARIO)
    else:
        atualizar_extracao(publicar=not args.sem_publicar, do_cache=args.do_cache)
