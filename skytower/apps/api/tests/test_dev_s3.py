# "><(((º> sabusabu <º)))><"
"""S3 emulato di `cde dev` salvato su disco: un oggetto scritto in un processo si rilegge in un altro con la
stessa versione e il bucket resta con l'Object Lock. Due processi veri, perché lo stato di moto è globale."""
from __future__ import annotations

import socket
import subprocess
import sys
import textwrap

SCRIPT = textwrap.dedent("""
    import sys, time
    from pathlib import Path
    import boto3
    from cde_api.tooling import dev_s3

    mode, state, port = sys.argv[1], Path(sys.argv[2]), int(sys.argv[3])
    s3 = boto3.client("s3", endpoint_url=dev_s3.start(port, state), region_name="eu-south-1")
    if mode == "scrivi":
        s3.create_bucket(Bucket="cde-prova", ObjectLockEnabledForBucket=True,
                         CreateBucketConfiguration={"LocationConstraint": "eu-south-1"})
        versione = s3.put_object(Bucket="cde-prova", Key="a/b.pdf", Body=b"%PDF" * 500)["VersionId"]
        print(versione)
        # Il salvataggio è asincrono e può capitare fra il bucket e l'oggetto: si aspetta quello con la versione.
        for _ in range(150):
            if state.exists() and versione.encode() in state.read_bytes():
                break
            time.sleep(0.2)
    else:
        o = s3.get_object(Bucket="cde-prova", Key="a/b.pdf", VersionId=sys.argv[4])
        lock = s3.get_object_lock_configuration(Bucket="cde-prova")["ObjectLockConfiguration"]["ObjectLockEnabled"]
        print(len(o["Body"].read()), lock)
""")


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _run(*args: str) -> str:
    out = subprocess.run([sys.executable, "-c", SCRIPT, *args],  # noqa: S603 - script del test, argomenti nostri
                         capture_output=True, text=True, timeout=120, check=True)
    return out.stdout.strip().splitlines()[-1]


def test_file_conservati_tra_due_avvii(tmp_path):
    state = tmp_path / "s3-state.pkl"
    version = _run("scrivi", str(state), str(_free_port()))
    assert state.exists() and not state.with_suffix(".tmp").exists()
    assert _run("leggi", str(state), str(_free_port()), version) == "2000 Enabled"


# I contenuti stanno in un file ciascuno, non nel pickle né in memoria (dal 29/12/2026: allegati da 1,9 GB).
CONTENUTI = textwrap.dedent("""
    import copy, os, pickle, sys
    from pathlib import Path
    import boto3
    from moto import mock_aws
    from moto.s3.models import FakeKey, s3_backends
    from cde_api.tooling import dev_s3

    os.environ.update(AWS_ACCESS_KEY_ID="x", AWS_SECRET_ACCESS_KEY="x")
    state = Path(sys.argv[1]); dir = dev_s3.cartella_oggetti(state)
    with mock_aws():
        s3 = boto3.client("s3", region_name="us-east-1")
        s3.create_bucket(Bucket="cde-prova")
        leggi = lambda k: s3.get_object(Bucket="cde-prova", Key=k)["Body"].read()
        grande = os.urandom(6 * 1024 * 1024)
        s3.put_object(Bucket="cde-prova", Key="uno", Body=b"uno")
        up = s3.create_multipart_upload(Bucket="cde-prova", Key="grande")["UploadId"]
        parti = [{"PartNumber": n, "ETag": s3.upload_part(Bucket="cde-prova", Key="grande", UploadId=up, PartNumber=n, Body=c)["ETag"]}
                 for n, c in ((1, grande), (2, b"coda"))]
        # pickle della versione precedente, coi contenuti dentro: si legge e passa alla forma nuova
        s3s = dev_s3._backends()
        state.write_bytes(pickle.dumps({"buckets": {a: {p: dict(b.buckets) for p, b in r.items() if b.buckets} for a, r in s3s.items()},
                                        "accounts": dict(s3s.bucket_accounts)}))
        assert state.stat().st_size > len(grande)
        dev_s3.load(state)
        assert leggi("uno") == b"uno"
        dev_s3.save(state)
        assert state.stat().st_size < 100_000 and len(list(dir.iterdir())) == 3       # uno + due parti
        dev_s3.load(state)                                     # riavvio a metà upload: le parti ci sono ancora
        s3.complete_multipart_upload(Bucket="cde-prova", Key="grande", UploadId=up, MultipartUpload={"Parts": parti})
        dev_s3.save(state)
        assert leggi("grande") == grande + b"coda" and len(list(dir.iterdir())) == 2  # parti cancellate
        assert s3.get_object(Bucket="cde-prova", Key="grande", Range="bytes=2-5")["Body"].read() == grande[2:6]
        k = next(k for k in dev_s3._oggetti() if k.name == "uno")   # una copia riscritta non tocca l'originale
        c = copy.deepcopy(k); c.value = b"altro"
        assert (k.value, c.value) == (b"uno", b"altro")
        s3.delete_object(Bucket="cde-prova", Key="grande")
        dev_s3.save(state)
        assert [f.read_bytes() for f in dir.iterdir()] == [b"uno"]
    print("ok")
""")


def test_contenuti_in_un_file_ciascuno(tmp_path):
    out = subprocess.run([sys.executable, "-c", CONTENUTI, str(tmp_path / "s3-state.pkl")],  # noqa: S603 - come sopra
                         capture_output=True, text=True, timeout=120, check=False)
    assert out.stdout.strip() == "ok", out.stderr[-2000:]
