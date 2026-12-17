# "><(((º> sabusabu <º)))><"
# -*- coding: utf-8 -*-
"""
Confronto sul SOLO TESTO: due documenti che arrivano da fonti diverse (un PDF
esportato da Word e uno fatto da un altro programma, una scansione e il suo
originale, un .docx e il PDF che ne è stato ricavato) hanno lo stesso testo ma
una forma diversa: righe che vanno a capo in altri punti, pagine che finiscono
altrove, parole spezzate col trattino a fine riga, virgolette e trattini
tipografici, legature, puntini degli elenchi, numeri di pagina.

Il confronto di sempre (confronta_pdf.line_ops) lavora riga per riga dentro una
coppia di pagine: con un'impaginazione diversa segna tutto come differenza. Qui
invece ogni documento diventa UN'UNICA SEQUENZA DI PAROLE, senza righe né
pagine, e il confronto si fa su quella: l'unica cosa che può cambiare è il
testo. Il risultato viene poi riportato sulle righe e sulle pagine del
documento A, nello stesso formato del confronto di sempre (ops equal / change /
del / add / moved con ya, yb), così pagina, report e revisione non cambiano.

Lo usa server.run_compare quando l'opzione «Solo il testo» è accesa (lo è di
suo). Spenta, resta il confronto riga per riga.

Cosa conta come forma e non come testo:
  - a capo e salti di pagina (le parole sono in fila, la riga non conta);
  - parola spezzata a fine riga col trattino ("contrat-" + "to" = "contratto");
  - varianti tipografiche dello stesso carattere (norma_tipografica);
  - puntini e trattini degli elenchi a inizio riga;
  - numeri di pagina da soli in testa o in fondo alla pagina;
  - intestazioni e piè di pagina ripetuti (se l'opzione è accesa), anche quando
    li ha uno solo dei due perché l'altro non ha pagine (.docx, testo);
  - numeri degli elenchi automatici di Word ("1.", "a)"), che nel .docx non
    sono scritti nel testo e nel PDF sì: solo se uno dei due è un .docx.
Cosa resta una differenza: ogni parola, numero o segno di punteggiatura
aggiunto, tolto o cambiato; maiuscole e minuscole (non in modo tollerante).
"""

import difflib
import math
import re
import unicodedata

from confronta_pdf import (RIPETUTE_BORDO, RIPETUTE_QUOTA,
                           _chiave_ripetuta, _conta_bordi, _solo_rumore,
                           norm_compare, righe_ripetute)

# --------------------------------------------------------------------------
# Varianti tipografiche: stesso testo scritto con caratteri diversi
# --------------------------------------------------------------------------

# Caratteri che non si vedono: trattino facoltativo (Word lo mette dove una
# parola PUÒ andare a capo), spazi di larghezza zero, segno d'ordine dei byte.
_INVISIBILI = dict.fromkeys(map(ord, "­​‌‍⁠﻿"))
# Virgolette, apostrofi e trattini: ogni programma ha i suoi. Word scrive “ ” ’
# e –, un PDF fatto altrove " ' e -; l'OCR sceglie a caso.
_VARIANTI = str.maketrans({
    "“": '"', "”": '"', "„": '"', "‟": '"', "«": '"', "»": '"', "″": '"',
    "‘": "'", "’": "'", "‚": "'", "‛": "'", "′": "'", "`": "'", "´": "'",
    "‐": "-", "‑": "-", "‒": "-", "–": "-", "—": "-", "―": "-", "−": "-",
})


def norma_tipografica(s: str) -> str:
    """Riporta a una forma sola i caratteri che cambiano con il programma che
    ha scritto il documento, senza toccare il testo: via i caratteri invisibili,
    legature sciolte (ﬁ -> fi), spazi speciali, puntini di sospensione (… ->
    ...), apici e pedici come cifre normali (m² -> m2: in Word è solo un
    carattere "in alto"), lettere accentate composte in un modo solo,
    virgolette e trattini tipografici come quelli della tastiera.
    Maiuscole, accenti e punteggiatura restano: sono testo."""
    s = s.translate(_INVISIBILI).translate(_VARIANTI)
    # NFKC fa il grosso (legature, spazi, apici, forme larghe); il secondo
    # passaggio riprende i segni che NFKC stesso produce (es. da "‵").
    return unicodedata.normalize("NFKC", s).translate(_VARIANTI)


def chiave_parola(parola: str, tolerant: bool) -> str:
    """Chiave con cui due parole si considerano uguali: la forma tipografica
    unica e, in modo tollerante, anche la pulizia del rumore OCR di sempre
    (confronta_pdf.norm_compare). Può venire vuota (parola di soli segni in
    modo tollerante): vedi confronta()."""
    k = norma_tipografica(parola)
    return norm_compare(k, True) if tolerant else k


# --------------------------------------------------------------------------
# Pulizia delle pagine: quello che c'è solo perché il testo sta su dei fogli
# --------------------------------------------------------------------------

# Numero di pagina da solo: "3", "- 3 -", "3/12", "pag. 3", "Pagina 3 di 12".
_NUMERO_PAGINA = re.compile(
    r"^\W*(?:pag(?:ina|\.)?\s*)?(\d{1,4})(?:\s*(?:di|/|of)\s*\d{1,4})?\W*$", re.IGNORECASE)
NUMERO_PAGINA_BORDO = 2      # si cerca solo nelle prime/ultime 2 righe della pagina


def _numeri_di_pagina(pagine: list[list[str]]) -> set[tuple[int, int]]:
    """(pagina, riga) delle righe che sono il numero della pagina. Una riga di
    sole cifre in fondo al foglio potrebbe essere un importo: vale come numero
    di pagina solo se cresce insieme alle pagine (numero - indice della pagina
    uguale su almeno metà delle pagine, e su almeno due)."""
    candidati: dict[int, list[tuple[int, int]]] = {}      # scarto -> [(pagina, riga)]
    for p, righe in enumerate(pagine):
        n = len(righe)
        bordo = set(range(min(NUMERO_PAGINA_BORDO, n))) | set(range(max(0, n - NUMERO_PAGINA_BORDO), n))
        for r in bordo:
            m = _NUMERO_PAGINA.match(righe[r])
            if m:
                candidati.setdefault(int(m.group(1)) - p, []).append((p, r))
    minimo = max(2, math.ceil(len(pagine) * 0.5))
    trovate: set[tuple[int, int]] = set()
    for scarto, posizioni in candidati.items():
        # documento di un foglio solo: non c'è una seconda pagina con cui verificare, vale solo l'"1" sul foglio 1
        if len({p for p, _ in posizioni}) >= minimo or (len(pagine) == 1 and scarto == 1):
            trovate.update(posizioni)
    return trovate


def _ripetute_di_un_solo_documento(pagine: list[list[str]]) -> set[str]:
    """Chiavi delle righe che si ripetono in testa o in fondo alle pagine di UN
    documento (stessa regola di confronta_pdf.righe_ripetute, che però le vuole
    in tutti e due). Serve quando l'altro documento non ha pagine (.docx,
    testo): lì intestazione e piè di pagina non compaiono affatto, e senza
    questa regola risulterebbero come testo aggiunto a ogni cambio di foglio.
    Bastano due pagine (la regola comune ne vuole RIPETUTE_MIN_PAGINE): togliere
    una riga da un documento solo non può nascondere una differenza, perché se
    l'altro quella riga ce l'ha davvero resta lì e si vede."""
    if len(pagine) < 2:
        return set()
    soglia = max(2, RIPETUTE_QUOTA * len(pagine))
    return {k for k, n in _conta_bordi(pagine).items() if n >= soglia}


def pulisci_pagine(pagine_a: list[list[str]], pagine_b: list[list[str]],
                   ripetute: bool = True) -> tuple[list[list[tuple[int, str]]], list[list[tuple[int, str]]], int]:
    """Toglie dalle pagine le righe che esistono solo per l'impaginazione.

    `pagine_a/b` = righe di ogni pagina già normalizzate e filtrate (come le
    passa server.run_compare). Ritorna le pagine di A e di B come liste di
    (indice della riga nella pagina di partenza, testo) e quante righe sono
    state tolte in tutto. L'indice di partenza serve a stimare dove sta la riga
    sul foglio (ya/yb) anche dopo aver tolto l'intestazione.

    Con `ripetute` spento non si toglie niente: l'utente vuole confrontare
    anche intestazioni e piè di pagina.
    """
    tolte = 0
    if not ripetute:
        return ([list(enumerate(r)) for r in pagine_a], [list(enumerate(r)) for r in pagine_b], 0)

    comuni = righe_ripetute(pagine_a, pagine_b)
    # L'altro documento è un foglio solo (di solito un .docx o un testo, che non
    # hanno pagine): le righe ripetute di questo non possono avere un compagno.
    solo_a = _ripetute_di_un_solo_documento(pagine_a) if len(pagine_b) == 1 else set()
    solo_b = _ripetute_di_un_solo_documento(pagine_b) if len(pagine_a) == 1 else set()

    pulite = []
    for pagine, chiavi in ((pagine_a, comuni | solo_a), (pagine_b, comuni | solo_b)):
        numeri = _numeri_di_pagina(pagine)
        doc = []
        for p, righe in enumerate(pagine):
            n = len(righe)
            tenute = []
            for r, testo in enumerate(righe):
                al_bordo = r < RIPETUTE_BORDO or r >= n - RIPETUTE_BORDO
                if (p, r) in numeri or (al_bordo and chiavi and _chiave_ripetuta(testo) in chiavi):
                    tolte += 1
                else:
                    tenute.append((r, testo))
            doc.append(tenute)
        pulite.append(doc)
    return pulite[0], pulite[1], tolte


# --------------------------------------------------------------------------
# Dal documento alla sequenza di parole
# --------------------------------------------------------------------------

# Segni degli elenchi puntati. - = caratteri "ad uso privato": i
# pallini di Word (font Symbol/Wingdings) escono così nel testo del PDF.
_PUNTINO = re.compile(r"^[•◦▪▫■□●○∙·‣⁃➢➤►▶◆◇✓✔*\--]+$")
# Numero di un elenco automatico: "1.", "12)", "(a)", "b.", "iv)", "1.2.3".
_NUMERO_ELENCO = re.compile(
    r"^(?:\(?\d{1,3}[.)]|\(?[a-zA-Z][.)]|\(?[ivxlcdm]{1,6}[.)]|\d{1,2}(?:\.\d{1,2}){1,3}\.?)$", re.IGNORECASE)


class Parole:
    """Le parole di un documento in fila, con dove stanno. Liste parallele
    (una voce per parola) invece di oggetti: su un documento lungo sono
    centinaia di migliaia di voci.

      testo   la parola com'è scritta (quella che si mostra)
      chiave  la chiave di confronto (chiave_parola)
      altra   seconda chiave possibile, solo per le parole ricucite a fine
              riga (vedi parole_del_documento); "" per le altre
      riga    indice in `righe` della riga a cui appartiene
      inizio  True se è la prima parola della sua riga
      fine    True se è l'ultima parola della sua riga
    e per le righe (una voce per riga rimasta dopo pulisci_pagine):
      righe   (pagina, indice nella pagina di partenza, testo)
      n_righe quante righe aveva ogni pagina prima della pulizia (per ya/yb)
    """

    def __init__(self):
        self.testo: list[str] = []
        self.chiave: list[str] = []
        self.altra: list[str] = []
        self.riga: list[int] = []
        self.inizio: list[bool] = []
        self.fine: list[bool] = []
        self.righe: list[tuple[int, int, str]] = []
        self.n_righe: list[int] = []

    def __len__(self) -> int:
        return len(self.testo)


def parole_del_documento(pagine: list[list[tuple[int, str]]], n_righe: list[int],
                         tolerant: bool) -> Parole:
    """Mette in fila le parole delle pagine pulite (pulisci_pagine).

    Due cose si sistemano qui perché dipendono dalla riga:
      - il puntino di un elenco a inizio riga non è testo e non entra;
      - la parola spezzata a fine riga si ricuce con l'inizio della riga dopo
        (anche se la riga dopo è sulla pagina seguente). Il trattino può essere
        quello dell'a capo ("contrat-" + "to" = "contratto") oppure far parte
        della parola ("italo-" + "francese" = "italo-francese"): dal solo
        documento non si può sapere, quindi la parola ricucita tiene tutte e
        due le chiavi e confronta() sceglie quella che c'è nell'altro documento.
    """
    out = Parole()
    out.n_righe = list(n_righe)
    for p, righe in enumerate(pagine):
        for r, testo in righe:
            out.righe.append((p, r, testo))

    in_sospeso = None      # indice della parola con il trattino a fine riga, da ricucire con la prossima
    for g, (_, _, testo) in enumerate(out.righe):
        parole = testo.split()
        if parole and _PUNTINO.match(norma_tipografica(parole[0])):
            parole = parole[1:]
        primo = len(out)
        for parola in parole:
            if in_sospeso is not None:
                # ricucitura: la parola resta sulla riga dove comincia
                testa = out.testo[in_sospeso]
                senza = chiave_parola(testa[:-1] + parola, tolerant)
                con = chiave_parola(testa + parola, tolerant)
                # di solito il trattino è solo l'a capo se la riga dopo riprende in minuscolo
                if parola[:1].islower():
                    out.chiave[in_sospeso], out.altra[in_sospeso] = senza, con
                    out.testo[in_sospeso] = testa[:-1] + parola
                else:
                    out.chiave[in_sospeso], out.altra[in_sospeso] = con, senza
                    out.testo[in_sospeso] = testa + parola
                in_sospeso = None
                continue
            out.testo.append(parola)
            out.chiave.append(chiave_parola(parola, tolerant))
            out.altra.append("")
            out.riga.append(g)
            out.inizio.append(False)
            out.fine.append(False)
        if len(out) > primo:
            out.inizio[primo] = True
            out.fine[-1] = True
            ultima = norma_tipografica(out.testo[-1])
            if len(ultima) > 1 and ultima.endswith("-") and ultima[-2].isalnum():
                in_sospeso = len(out) - 1
    return out


def _scegli_chiavi_ricucite(a: Parole, b: Parole) -> None:
    """Per ogni parola ricucita a fine riga tiene, fra le sue due chiavi, quella
    che esiste nell'altro documento (dove magari la parola sta tutta su una
    riga e si vede com'è scritta davvero). Se non c'è nessuna delle due resta
    la prima: è una differenza comunque."""
    for questo, altro in ((a, b), (b, a)):
        presenti = set(altro.chiave) | {k for k in altro.altra if k}
        for i, seconda in enumerate(questo.altra):
            if seconda and questo.chiave[i] not in presenti and seconda in presenti:
                questo.chiave[i] = seconda


# --------------------------------------------------------------------------
# Il confronto
# --------------------------------------------------------------------------

# Stato di una parola dopo il confronto.
UGUALE, DIVERSA, SPOSTATA, SPAZI, FORMA = "=", "d", "m", "s", "f"
#   UGUALE    c'è anche nell'altro documento, nello stesso punto
#   DIVERSA   tolta, aggiunta o cambiata: è una differenza
#   SPOSTATA  il pezzo c'è identico nell'altro documento, in un altro punto
#   SPAZI     stesse lettere, spezzate diversamente ("T otale" / "Totale"):
#             quasi sempre è come il programma ha scritto il PDF -> "incerta"
#   FORMA     numero di elenco automatico o segno senza chiave: non è testo

SPOSTATA_MIN_PAROLE = 5      # sotto, un pezzo "uguale altrove" è un caso (es. "di cui al")
# Oltre questa lunghezza il confronto parola per parola completo costerebbe
# troppo (cresce col quadrato sulle parole frequenti): si usa l'euristica di
# difflib che ancora il confronto sulle parole rare. Il risultato è lo stesso
# salvo casi limite su testi molto ripetitivi.
PAROLE_CONFRONTO_PIENO = 6000


def _blocchi(ka: list[str], kb: list[str]) -> list[tuple[str, int, int, int, int]]:
    """Le operazioni che portano la sequenza ka in kb (come get_opcodes di
    difflib). Testa e coda uguali si saltano prima: due versioni dello stesso
    documento sono quasi tutte uguali e così il confronto vero lavora solo sul
    pezzo che cambia."""
    na, nb = len(ka), len(kb)
    testa = 0
    while testa < na and testa < nb and ka[testa] == kb[testa]:
        testa += 1
    coda = 0
    while coda < na - testa and coda < nb - testa and ka[na - 1 - coda] == kb[nb - 1 - coda]:
        coda += 1
    out = []
    if testa:
        out.append(("equal", 0, testa, 0, testa))
    ma, mb = ka[testa:na - coda], kb[testa:nb - coda]
    if ma or mb:
        pieno = max(len(ma), len(mb)) <= PAROLE_CONFRONTO_PIENO
        sm = difflib.SequenceMatcher(None, ma, mb, autojunk=not pieno)
        for tag, i1, i2, j1, j2 in sm.get_opcodes():
            out.append((tag, i1 + testa, i2 + testa, j1 + testa, j2 + testa))
    if coda:
        out.append(("equal", na - coda, na, nb - coda, nb))
    return out


def _senza_cifre(chiavi: list[str]) -> bool:
    return not any(ch.isdigit() for k in chiavi for ch in k)


def confronta(pagine_a: list[list[str]], pagine_b: list[list[str]], *, tolerant: bool = False,
              ripetute: bool = True, numerazione_auto: bool = False) -> dict:
    """Confronta due documenti sul solo testo.

    `pagine_a/b`: per ogni pagina le sue righe, già normalizzate e passate dai
    filtri «ignora» dell'utente. `ripetute`: togli intestazioni e piè di pagina
    ripetuti. `numerazione_auto`: uno dei due è un .docx, i numeri degli elenchi
    che ha solo l'altro non contano.

    Ritorna:
      "pagine": una voce per pagina di A (ce n'è sempre almeno una):
          {"ops": [...], "pagina_b": pagina di B (da 1) dove sta il testo di
           questa pagina, "stessa_forma": True se le due pagine hanno le stesse
           righe (allora ha senso confrontarne anche l'immagine)}
          Le ops sono quelle di confronta_pdf.line_ops (equal, change con a/b e
          "incerta", del, add, moved), una per riga di A più le righe aggiunte
          in B, ognuna già con ya/yb (posizione stimata sul foglio, 0-1) e "pb"
          (pagina di B a cui si riferisce yb).
      "tolte": righe di impaginazione tolte (intestazioni, numeri di pagina).
    """
    righe_a, righe_b, tolte = pulisci_pagine(pagine_a, pagine_b, ripetute)
    a = parole_del_documento(righe_a, [len(p) for p in pagine_a], tolerant)
    b = parole_del_documento(righe_b, [len(p) for p in pagine_b], tolerant)
    _scegli_chiavi_ricucite(a, b)

    na, nb = len(a), len(b)
    stato_a, stato_b = [UGUALE] * na, [UGUALE] * nb
    blocchi = _blocchi(a.chiave, b.chiave)

    # --- che cosa è ogni pezzo non uguale
    tolti: dict[tuple, list[tuple[int, int]]] = {}      # chiavi del pezzo -> dove sta in A
    for tag, i1, i2, j1, j2 in blocchi:
        if tag == "equal":
            continue
        ka, kb = a.chiave[i1:i2], b.chiave[j1:j2]
        if tag == "replace" and "".join(ka) == "".join(kb) and _senza_cifre(ka):
            # stesse lettere, altri spazi: mai sui numeri ("1 000" e "1000" restano una differenza)
            stato_a[i1:i2] = [SPAZI] * (i2 - i1)
            stato_b[j1:j2] = [SPAZI] * (j2 - j1)
            continue
        stato_a[i1:i2] = [DIVERSA] * (i2 - i1)
        stato_b[j1:j2] = [DIVERSA] * (j2 - j1)
        if i2 - i1 >= SPOSTATA_MIN_PAROLE:
            tolti.setdefault(tuple(ka), []).append((i1, i2))
        if numerazione_auto and tag != "replace":
            # numero di elenco che ha solo uno dei due, a inizio riga
            # (si guarda la parola scritta: in modo tollerante la chiave ha già perso il punto)
            if i2 - i1 == 1 and a.inizio[i1] and _NUMERO_ELENCO.match(norma_tipografica(a.testo[i1])):
                stato_a[i1] = FORMA
            if j2 - j1 == 1 and b.inizio[j1] and _NUMERO_ELENCO.match(norma_tipografica(b.testo[j1])):
                stato_b[j1] = FORMA
    # pezzo tolto in un punto e aggiunto identico in un altro: spostato
    for tag, i1, i2, j1, j2 in blocchi:
        if tag != "equal" and j2 - j1 >= SPOSTATA_MIN_PAROLE:
            posti = tolti.get(tuple(b.chiave[j1:j2]))
            if posti:
                s1, s2 = posti.pop(0)
                stato_a[s1:s2] = [SPOSTATA] * (s2 - s1)
                stato_b[j1:j2] = [SPOSTATA] * (j2 - j1)
    # parole senza chiave (soli segni, in modo tollerante): non sono testo
    for stato, doc in ((stato_a, a), (stato_b, b)):
        for i, k in enumerate(doc.chiave):
            if not k and stato[i] != UGUALE:
                stato[i] = FORMA

    # --- riporta il confronto sulle righe di A
    # Per ogni riga di A: le sue parole in ordine e, in mezzo, le parole di B
    # che le corrispondono. Voce = (lato "a"|"b"|"=", indice in A o -1, indice in B o -1).
    per_riga: list[list[tuple[str, int, int]]] = [[] for _ in a.righe]
    # righe intere aggiunte in B, da mostrare prima della riga di A indicata
    # (len(a.righe) = in fondo al documento): ognuna è la lista delle sue parole
    aggiunte: dict[int, list[list[int]]] = {}

    def riga_di(i: int) -> int:
        """Riga di A a cui attaccare qualcosa che sta al posto della parola i."""
        if not a.righe:
            return -1
        return a.riga[i] if i < na else a.riga[na - 1] if na else len(a.righe) - 1

    for tag, i1, i2, j1, j2 in blocchi:
        if tag == "equal":
            for k in range(i2 - i1):
                per_riga[a.riga[i1 + k]].append(("=", i1 + k, j1 + k))
        elif tag == "delete":
            for i in range(i1, i2):
                per_riga[a.riga[i]].append(("a", i, -1))
        elif tag == "replace":
            for i in range(i1, i2):
                per_riga[a.riga[i]].append(("a", i, -1))
            tot_a, tot_b = i2 - i1, j2 - j1
            # Le parole di B vanno sulle righe di A del pezzo. Pezzi di lunghezza
            # simile (una frase riscritta): in proporzione, riga per riga. Pezzi
            # molto diversi (tre righe sostituite da due parole): tutte sulla
            # prima riga, altrimenti finirebbero una per riga, sparse fra le
            # righe tolte e illeggibili.
            simili = tot_a <= 2 * tot_b and tot_b <= 2 * tot_a
            for j in range(j1, j2):
                i = i1 + min(tot_a - 1, (j - j1) * tot_a // tot_b) if simili else i1
                per_riga[a.riga[i]].append(("b", -1, j))
        else:  # insert: parole che ha solo B, prima della parola i1 di A
            _metti_aggiunte(a, b, i1, j1, j2, per_riga, aggiunte, riga_di)

    return {"pagine": _righe_in_ops(a, b, stato_a, stato_b, per_riga, aggiunte, tolerant,
                                    max(1, len(pagine_a))),
            "tolte": tolte}


def _metti_aggiunte(a: Parole, b: Parole, i1: int, j1: int, j2: int,
                    per_riga: list, aggiunte: dict, riga_di) -> None:
    """Dove mostrare un pezzo che ha solo B (parole j1..j2, prima della parola
    i1 di A). In mezzo a una riga di A: dentro quella riga. Fra due righe di A:
    le righe INTERE di B diventano righe aggiunte a sé; l'inizio che continua
    una riga di B va in coda alla riga prima di A, la fine che prosegue va in
    testa alla riga dopo, così ogni parola aggiunta si legge nel suo contesto."""
    na = len(a)
    # gruppi di parole per riga di B
    gruppi: list[list[int]] = []
    for j in range(j1, j2):
        if gruppi and b.riga[gruppi[-1][-1]] == b.riga[j]:
            gruppi[-1].append(j)
        else:
            gruppi.append([j])
    if not a.righe:                                   # A senza righe: tutto aggiunto in fondo
        aggiunte.setdefault(0, []).extend(gruppi)
        return
    if i1 < na and not a.inizio[i1]:                  # in mezzo a una riga di A
        for j in range(j1, j2):
            per_riga[a.riga[i1]].append(("b", -1, j))
        return
    prima = a.riga[i1 - 1] if i1 > 0 else None        # riga di A che precede
    dopo = a.riga[i1] if i1 < na else None            # riga di A che segue
    for n, gruppo in enumerate(gruppi):
        intera = b.inizio[gruppo[0]] and b.fine[gruppo[-1]]
        if intera:
            aggiunte.setdefault(dopo if dopo is not None else len(a.righe), []).append(gruppo)
        elif n == 0 and not b.inizio[gruppo[0]] and prima is not None:
            per_riga[prima] += [("b", -1, j) for j in gruppo]       # continua la riga prima
        elif dopo is not None:
            per_riga[dopo] += [("b", -1, j) for j in gruppo]        # comincia la riga dopo
        else:
            per_riga[riga_di(i1)] += [("b", -1, j) for j in gruppo]


def _y(indice: int, n: int) -> float:
    """Posizione verticale stimata (0-1) della riga `indice` su un foglio di n
    righe, con i margini tipici: stessa formula di server._posizioni."""
    return round(0.06 + 0.88 * (indice + 0.5) / max(n, 1), 4)


def _segmenti(voci: list[tuple[bool, str]]) -> list[dict]:
    """[(uguale?, parola)] -> segmenti {"eq", "s"} con le parole vicine dello
    stesso tipo unite: il formato delle op "change" di confronta_pdf."""
    out: list[dict] = []
    for eq, parola in voci:
        if out and out[-1]["eq"] == eq:
            out[-1]["s"] += " " + parola
        else:
            out.append({"eq": eq, "s": parola})
    return out


def _righe_in_ops(a: Parole, b: Parole, stato_a: list[str], stato_b: list[str],
                  per_riga: list, aggiunte: dict, tolerant: bool, n_pagine: int) -> list[dict]:
    """Dalle righe di A con le loro parole (per_riga) alle ops per pagina."""
    pagine = [{"ops": [], "pagina_b": None, "stessa_forma": False} for _ in range(n_pagine)]
    # posizione in B dell'ultima parola incontrata: una riga tolta non ha parole
    # di B sue e prende quella di prima, così l'anteprima di B resta lì vicino
    ultimo_b = {"pb": 1, "yb": _y(0, 1)}

    def posto_b(j: int) -> None:
        p, r, _ = b.righe[b.riga[j]]
        ultimo_b["pb"], ultimo_b["yb"] = p + 1, _y(r, b.n_righe[p] if p < len(b.n_righe) else 1)

    def chiudi(op: dict, pagina: int, ya: float) -> None:
        op["ya"], op["yb"], op["pb"] = ya, ultimo_b["yb"], ultimo_b["pb"]
        pagine[pagina]["ops"].append(op)
        if pagine[pagina]["pagina_b"] is None:
            pagine[pagina]["pagina_b"] = ultimo_b["pb"]

    def righe_aggiunte(g: int, pagina: int, ya: float) -> None:
        for gruppo in aggiunte.get(g, []):
            vive = [j for j in gruppo if stato_b[j] not in (SPOSTATA, FORMA)]
            if not vive:
                continue                              # spostata (si vede dov'era in A) o sola forma
            posto_b(gruppo[0])
            chiudi({"type": "add", "text": " ".join(b.testo[j] for j in gruppo)}, pagina, ya)

    ultima_pagina, ultima_ya = 0, _y(0, 1)
    for g, (p, r, testo) in enumerate(a.righe):
        ya = _y(r, a.n_righe[p] if p < len(a.n_righe) else 1)
        ultima_pagina, ultima_ya = p, ya
        righe_aggiunte(g, p, ya)
        voci = per_riga[g]
        primo_b = next((j for _, _, j in voci if j >= 0), None)
        if primo_b is not None:
            posto_b(primo_b)

        # Parole non uguali della riga. Quelle di B arrivate qui da un altro punto
        # (SPOSTATA) non contano: lo spostamento si mostra dove il pezzo stava in A.
        diverse_a = [stato_a[i] for lato, i, _ in voci
                     if lato in ("a", "=") and stato_a[i] not in (UGUALE, FORMA)]
        diverse_b = [stato_b[j] for lato, _, j in voci
                     if lato == "b" and stato_b[j] not in (UGUALE, FORMA, SPOSTATA)]
        diverse = diverse_a + diverse_b
        if not diverse:
            chiudi({"type": "equal", "text": testo}, p, ya)
            continue
        if not diverse_b and all(s == SPOSTATA for s in diverse_a):
            chiudi({"type": "moved", "text": testo}, p, ya)
            continue

        voci_a = [(stato_a[i] in (UGUALE, FORMA), a.testo[i]) for lato, i, _ in voci if lato in ("a", "=")]
        voci_b = [(lato == "=" or stato_b[j] == FORMA, b.testo[j]) for lato, _, j in voci
                  if lato in ("b", "=") and not (lato == "b" and stato_b[j] == SPOSTATA)]
        if not voci_a:
            # riga di A senza parole sue (solo il puntino di un elenco): resta com'è, il resto è aggiunto
            chiudi({"type": "equal", "text": testo}, p, ya)
            chiudi({"type": "add", "text": " ".join(parola for _, parola in voci_b)}, p, ya)
            continue
        solo_spazi = all(s == SPAZI for s in diverse)
        niente_in_comune = not any(eq for eq, _ in voci_a)
        if niente_in_comune and not solo_spazi:
            # riga di A senza una parola rimasta: tolta, e quello che B ha al suo posto è aggiunto
            chiudi({"type": "del", "text": testo}, p, ya)
            nuove = [parola for _, parola in voci_b]
            if nuove:
                chiudi({"type": "add", "text": " ".join(nuove)}, p, ya)
            continue
        op = {"type": "change", "a": _segmenti(voci_a), "b": _segmenti(voci_b)}
        if solo_spazi or (tolerant and _solo_rumore(op["a"], op["b"])):
            op["incerta"] = True
        chiudi(op, p, ya)
    righe_aggiunte(len(a.righe), ultima_pagina, ultima_ya)

    # pagina di B per le pagine di A rimaste senza ops (pagina vuota) e stessa forma
    inizi_a, inizi_b = _inizi_di_riga(a), _inizi_di_riga(b)
    pb = 1
    for n, pagina in enumerate(pagine):
        pb = pagina["pagina_b"] = pagina["pagina_b"] or pb
        pagina["stessa_forma"] = _stessa_forma(inizi_a.get(n, []), inizi_b.get(pb - 1, []))
    return pagine


def _inizi_di_riga(doc: Parole) -> dict[int, list[str]]:
    """Per ogni pagina, la chiave della prima parola di ogni sua riga."""
    out: dict[int, list[str]] = {}
    for i, g in enumerate(doc.riga):
        if doc.inizio[i]:
            out.setdefault(doc.righe[g][0], []).append(doc.chiave[i])
    return out


def _stessa_forma(inizi_a: list[str], inizi_b: list[str]) -> bool:
    """True se le due pagine hanno la stessa impaginazione: stesso numero di
    righe e quasi tutte che cominciano con la stessa parola. Solo allora il
    confronto delle immagini (riquadri, «testo uguale, grafica diversa») dice
    qualcosa: con le righe a capo in altri punti ogni pixel è diverso."""
    if not inizi_a or len(inizi_a) != len(inizi_b):
        return False
    return sum(1 for x, y in zip(inizi_a, inizi_b) if x == y) >= 0.7 * len(inizi_a)
