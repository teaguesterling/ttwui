"""Test-only: a throwaway certificate for localhost, written under a folder the test owns."""
import pathlib
import shutil
import subprocess


def make_test_cert(folder):
    """Write cert.pem and key.pem under `folder` (a pytest tmp_path); return their paths."""
    if not shutil.which("openssl"):
        raise AssertionError("openssl is not installed: this test needs the openssl command")
    folder = pathlib.Path(folder)
    cert, key = folder / "cert.pem", folder / "key.pem"
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                    "-subj", "/CN=localhost",
                    "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1",
                    "-keyout", str(key), "-out", str(cert)],
                   check=True, capture_output=True)
    return cert, key
