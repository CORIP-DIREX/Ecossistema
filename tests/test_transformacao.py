import pytest

from src.transformacao import (ErroTransformacao, _ident_proposicao, _data_iso, _numero, _repercussao_composta,
                               transformar_csv)

CABECALHO = ("Post - Link,Post - Descrição,Prop 1 - Ident.,Prop 2 - Ident.,Rede Local Post,01 - Data,"
             "02 - Rede,Mtrc - Alcance,Mtrc - Compartilhar,Mtrc - Comentários,Mtrc - Curtidas,"
             "Mtrc/Calc - Interações,#REF!,#REF!")


@pytest.mark.parametrize("entrada,esperado", [
    ("11 de dezembro de 2024", "2024-12-11"),
    ("1 de março de 2026", "2026-03-01"),
    ("20 de out. de 2026", "2026-10-20"),
    ("05/01/2025", "2025-01-05"),
    ("", None), ("ontem", None), ("40 de maio de 2025", None),
])
def test_data_iso(entrada, esperado):
    assert _data_iso(entrada) == esperado


@pytest.mark.parametrize("entrada,esperado", [
    ("1400000", 1400000), ("1.400.000", 1400000), ("17.500,00", 17500), ("2104,1", 2104.1),
    ("3,95%", 3.95), ("12.5", 12.5), ("", None), ("n/d", None),
])
def test_numero(entrada, esperado):
    assert _numero(entrada) == esperado


def test_repercussao_bate_com_looker():
    # post do TikTok de 20/out/2026: Looker mostra 19.604,1
    comp = {"Mtrc - Alcance": 1400000, "Mtrc - Curtidas": 44400,
            "Mtrc - Comentários": 1062, "Mtrc - Compartilhar": 9844}
    assert _repercussao_composta(comp) == pytest.approx(19604.1)
    # YouTube de 19/nov/2025: Looker mostra 13.711,38
    comp = {"Mtrc - Alcance": 843130, "Mtrc - Curtidas": 46038,
            "Mtrc - Comentários": 7230, "Mtrc - Compartilhar": 12772}
    assert _repercussao_composta(comp) == pytest.approx(13711.38)


def test_repercussao_vazios():
    assert _repercussao_composta({}) is None
    assert _repercussao_composta({"Mtrc - Alcance": 1000}) == pytest.approx(12.5)


def test_transformar_csv_linha_crua_e_preenchimento():
    csv = (CABECALHO + "\n"
           'https://x.com/a,"Texto, com vírgula",PL 1/2025,,Feed,9 de dezembro de 2025,Rede X,'
           "1000,10,20,30,60,,\n"
           ",,,,,,,,,,,,,\n")  # linha de preenchimento: descartada
    linhas = transformar_csv(csv)
    assert linhas == [["2025-12-09", "Rede X", "Feed", "https://x.com/a", "Texto, com vírgula",
                       "PL 1/2025", None, 1000, 60, 12.5 + 0.75 + 2.5 + 0.875]]


def test_cabecalho_sem_coluna_falha():
    with pytest.raises(ErroTransformacao, match="faltam"):
        transformar_csv("Post - Link,01 - Data,02 - Rede\nx,1 de maio de 2025,Instagram\n")


def test_interacoes_vazia_vira_zero_e_demais_seguem_null():
    csv = (CABECALHO + "\n"
           "https://x.com/a,Texto,,,Feed,9 de dezembro de 2025,Rede X,1000,10,20,30,,,\n"
           "https://x.com/b,Texto,,,Feed,9 de dezembro de 2025,Rede X,,,,,null,,\n")
    linhas = transformar_csv(csv)
    assert [l[8] for l in linhas] == [0, 0]        # interações
    assert [l[7] for l in linhas] == [1000, None]  # alcance continua null


@pytest.mark.parametrize("entrada,esperado", [
    ("Múltiplos", None), ("MULTIPLOS", None), (" múltiplos ", None),
    ("PL 1/2025", "PL 1/2025"), ("", None),
])
def test_ident_proposicao_descarta_multiplos(entrada, esperado):
    assert _ident_proposicao(entrada) == esperado
