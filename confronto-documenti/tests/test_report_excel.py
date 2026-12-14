# "><(((º> sabusabu <º)))><"
"""Revisione di sicurezza del 14/12/2026: l'elenco Excel delle differenze (server.build_report_xlsx) non deve
trasformare in formule il testo dei documenti confrontati.

openpyxl scrive come formula ogni stringa che comincia con "="; il testo viene dai documenti (anche di terzi), dai
nomi dei file e dalle note di revisione. server.py si importa in un processo a parte, come in
test_password_e_portale.py: all'import legge le variabili d'ambiente e monta il gate del portale, e qui non devono
toccare gli altri test."""
import json
import os
import subprocess
import sys
from pathlib import Path

CARTELLA = Path(__file__).resolve().parent.parent

PROVA = r"""
import io, json, sys
sys.path.insert(0, sys.argv[1])
import openpyxl
import server
cattiva = '=HYPERLINK("http://esempio.invalid";"clicca")'
job = {"name_a": "=1+1.pdf", "name_b": "b.pdf", "message": "=2+2",
       "revisione": {"0:0": {"stato": "ok", "nota": "=3+3"}},
       "results": [{"page_a": 1, "page_b": 1, "status": "diff", "ops": [{"type": "add", "text": cattiva}]}]}
libro = openpyxl.load_workbook(io.BytesIO(server.build_report_xlsx(job)))
formule = [c.coordinate for foglio in libro for riga in foglio.iter_rows() for c in riga if c.data_type == "f"]
print(json.dumps({"formule": formule, "testo": libro["Differenze"]["F2"].value == cattiva,
                  "nota": libro["Differenze"]["J2"].value, "nome": libro["Confronto"]["B1"].value}))
"""


def test_excel_senza_formule_dal_testo_dei_documenti(tmp_path):
    env = {**os.environ, "COSEDIL_SSO": "off", "CONFRONTO_DATI": str(tmp_path)}
    env.pop("CONFRONTO_PASSWORD", None)
    r = subprocess.run([sys.executable, "-c", PROVA, str(CARTELLA)],
                       capture_output=True, text=True, env=env, cwd=CARTELLA, timeout=120)
    assert r.returncode == 0, r.stderr
    esito = json.loads(r.stdout.strip().splitlines()[-1])
    assert esito == {"formule": [], "testo": True, "nota": "=3+3", "nome": "=1+1.pdf"}
