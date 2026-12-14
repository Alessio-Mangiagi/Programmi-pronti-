# "><(((º> sabusabu <º)))><"
"""Riga di comando del motore della firma digitale, usata da tutti i programmi della suite (Node e Python)
con l'ambiente Python di `shared/firma/.venv` (le librerie di verifica stanno solo lì).

  python firma.py apri FILE [--nome NOME] [--documento DOC] [--estrai USCITA] [--senza-rete] [--senza-verifica]
                    [--ancore CARTELLA]
      Apre un file firmato (.p7m, .tsd, .m7m, PDF con la firma dentro; .p7s con --documento = il file firmato):
      scrive il documento contenuto in USCITA e stampa su stdout il rapporto in JSON (stessi campi di
      firma_digitale.apri, senza i byte; in più "file_estratto"). Un file non firmato dà {"firmato": false} e,
      con --estrai, viene copiato com'è.
  python firma.py aggiorna-elenchi [--fonte eu|it]
      Scarica di nuovo gli elenchi ufficiali degli enti fiduciari nella cache (lo fanno da soli i programmi
      quando la cache ha più di FIRMA_ELENCHI_ORE ore).
  python firma.py controlla FILE [--nome NOME]
      Esce con 0 se il file è una busta firmata o un PDF con la firma dentro, 1 altrimenti (senza librerie
      pesanti).

Uscita: 0 riuscito (anche se la firma risulta non valida: lo dice il rapporto), 2 busta illeggibile
({"errore": "..."} su stdout), 1 errore inatteso. Variabili: FIRMA_ELENCHI, FIRMA_ELENCHI_ORE, FIRMA_CACHE_DIR
(vedi elenchi_fiduciari.py), FIRMA_ANCORE_EXTRA = cartella di certificati di fiducia in più,
FIRMA_SOLO_INTERNET=1 = collegarsi solo a indirizzi pubblici di internet (vedi _solo_internet; la usa Confronto
Documenti online, dove i documenti arrivano da fuori; nella suite in rete locale resta spenta).
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))


def _ancore(cartella: str | None) -> list:
    cartella = cartella or os.environ.get("FIRMA_ANCORE_EXTRA")
    # cartella indicata ma assente (variabile rimasta da una prova, disco scollegato): si ignora, come se non ci
    # fosse, invece di far fallire l'apertura di ogni busta; i certificati di fiducia in più sono un di più
    if not cartella or not Path(cartella).is_dir():
        return []
    import elenchi_fiduciari
    return [elenchi_fiduciari.carica_certificato(p) for p in sorted(Path(cartella).iterdir())
            if p.suffix.lower() in (".cer", ".crt", ".pem", ".der")]


def _indirizzi_pubblici(risultati: list) -> list:
    """Dei risultati di socket.getaddrinfo tiene solo quelli con un indirizzo pubblico di internet: via quelli di
    questa macchina (127.0.0.1, ::1), delle reti private (10.x, 172.16-31.x, 192.168.x, fc00::/7), quelli
    "link-local" (169.254.x, dove i servizi cloud tengono i dati riservati della macchina, fe80::/10), quelli dei
    gestori (100.64.x) e ogni altro indirizzo riservato. Un IPv4 scritto dentro un IPv6 (::ffff:10.0.0.1,
    64:ff9b::10.0.0.1) si giudica per l'IPv4 che contiene."""
    import ipaddress
    nat64 = ipaddress.ip_network("64:ff9b::/96")
    buoni = []
    for r in risultati:
        try:
            ip = ipaddress.ip_address(str(r[4][0]).split("%", 1)[0])
        except ValueError:
            continue
        if ip.version == 6 and ip.ipv4_mapped is not None:
            ip = ip.ipv4_mapped
        elif ip.version == 6 and ip in nat64:
            ip = ipaddress.ip_address(int(ip) & 0xFFFFFFFF)
        if ip.is_global and not ip.is_multicast:
            buoni.append(r)
    return buoni


def _solo_internet() -> None:
    """Con FIRMA_SOLO_INTERNET=1: da qui in poi questo processo risolve i nomi solo verso indirizzi pubblici.

    Perché: per verificare una firma si scaricano elenchi di revoca, risposte OCSP e certificati intermedi dagli
    indirizzi scritti DENTRO i certificati del documento. Un documento preparato ad arte può metterci l'indirizzo
    di un servizio interno (http://127.0.0.1:..., http://192.168...., i dati riservati della macchina nel cloud):
    il motore lo chiamerebbe da dentro la rete di chi verifica. Dove i documenti arrivano da fuori (Confronto
    Documenti online) non deve succedere.
    Come: requests e urllib passano da socket.getaddrinfo per sapere a quale indirizzo collegarsi (anche con un
    IP scritto in chiaro e a ogni reindirizzamento) e si collegano solo a quello che lei risponde; qui la si
    sostituisce con una che scarta gli indirizzi non pubblici e, se non ne resta nessuno, fallisce come un nome
    che non esiste. Per la verifica è un indirizzo non raggiungibile come un altro: la revoca risulta «non
    controllabile», il resto del rapporto non cambia. Va insieme a firma_digitale._canale_di_rete, che con la
    stessa variabile fa scaricare a pyhanko tutto con requests: aiohttp, la sua scelta quando c'è, con un IP
    scritto in chiaro non chiede niente a getaddrinfo e passerebbe. Chi aggiunge al motore un altro modo di
    andare in rete deve farlo passare da qui (lo controlla test_firma.py, SoloInternet).
    Spento se la variabile manca: nella suite in rete locale ci può essere un proxy aziendale su un indirizzo
    interno, e lì i documenti li carica chi lavora in azienda."""
    if os.environ.get("FIRMA_SOLO_INTERNET", "").strip().lower() not in ("1", "si", "true", "on"):
        return
    import socket
    originale = socket.getaddrinfo
    if getattr(originale, "solo_internet", False):          # già sostituita (main chiamato due volte nei test)
        return

    def solo_pubblici(host, *args, **kwargs):
        buoni = _indirizzi_pubblici(originale(host, *args, **kwargs))
        if not buoni:
            raise socket.gaierror(socket.EAI_NONAME, f"{host}: indirizzo non pubblico, rifiutato (FIRMA_SOLO_INTERNET)")
        return buoni

    solo_pubblici.solo_internet = True
    socket.getaddrinfo = solo_pubblici


def main(argv=None) -> int:
    _solo_internet()
    ap = argparse.ArgumentParser(description="Firma digitale (.p7m, .p7s, .tsd, .m7m, PAdES) della suite Cosedil")
    sub = ap.add_subparsers(dest="comando", required=True)
    a = sub.add_parser("apri")
    a.add_argument("file")
    a.add_argument("--nome", help="nome originale del file (se il file su disco è temporaneo)")
    a.add_argument("--documento", help="il documento firmato, per una firma staccata .p7s")
    a.add_argument("--estrai", help="dove scrivere il documento contenuto")
    a.add_argument("--senza-rete", action="store_true")
    a.add_argument("--senza-verifica", action="store_true")
    a.add_argument("--ancore", help="cartella di certificati di fiducia in più")
    g = sub.add_parser("aggiorna-elenchi")
    g.add_argument("--fonte", choices=["eu", "it"])
    c = sub.add_parser("controlla")
    c.add_argument("file")
    c.add_argument("--nome")
    args = ap.parse_args(argv)

    if args.comando == "controlla":
        from busta import e_busta_firmata, e_pdf_firmato                # riconoscimento leggero, senza asn1crypto
        dati = Path(args.file).read_bytes()
        return 0 if e_busta_firmata(dati, args.nome or args.file) or e_pdf_firmato(dati) else 1

    if args.comando == "aggiorna-elenchi":
        import elenchi_fiduciari
        lock = Path(elenchi_fiduciari._cartella()) / "aggiornamento.lock"
        try:
            dati = elenchi_fiduciari.scarica(args.fonte)
            print(json.dumps({"aggiornato": dati["aggiornato"], "fonte": dati["fonte"], "elenchi": dati["elenchi"],
                              "servizi": len(dati["servizi"]), "errori": dati["errori"]}, ensure_ascii=False))
            return 0
        finally:
            lock.unlink(missing_ok=True)

    import firma_digitale
    dati = Path(args.file).read_bytes()
    try:
        documento = Path(args.documento).read_bytes() if args.documento else None
        esito = firma_digitale.apri(dati, args.nome or Path(args.file).name, documento=documento,
                                    verifica=not args.senza_verifica, rete=not args.senza_rete,
                                    ancore_extra=_ancore(args.ancore))
    except firma_digitale.FirmaErrore as e:
        print(json.dumps({"errore": str(e)}, ensure_ascii=False))
        return 2
    contenuto = esito.pop("contenuto")
    if args.estrai:
        Path(args.estrai).write_bytes(contenuto)
        esito["file_estratto"] = args.estrai
    esito["dimensione_contenuto"] = len(contenuto)
    sys.stdout.reconfigure(encoding="utf-8")
    print(json.dumps(esito, ensure_ascii=False, default=str))
    return 0


if __name__ == "__main__":
    sys.exit(main())
