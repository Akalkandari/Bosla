"""Makes the APK signing key from the SIGN_PASSWORD secret: the same secret always gives the same key and certificate,
so updates install over the old version and no key file is ever stored. Usage: signing_key.py OUT.p12"""
import datetime, hashlib, os, sys
from cryptography import x509
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import BestAvailableEncryption, pkcs12
from cryptography.x509.oid import NameOID

ORDER = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551   # of the curve P-256

def make(password):
    seed = hashlib.scrypt(password.encode(), salt=b'app.bosla signing key 1', n=2 ** 18, r=8, p=1, maxmem=2 ** 29, dklen=48)   # slow on purpose: guessing must be hopeless
    key = ec.derive_private_key(int.from_bytes(seed, 'big') % (ORDER - 1) + 1, ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, 'Bosla')]); utc = datetime.timezone.utc
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(1)
            .not_valid_before(datetime.datetime(2026, 1, 1, tzinfo=utc)).not_valid_after(datetime.datetime(2076, 1, 1, tzinfo=utc))
            .sign(key, hashes.SHA256(), ecdsa_deterministic=True))
    return key, cert

if __name__ == '__main__':
    p = os.environ['SIGN_PASSWORD']
    if len(p) < 20: sys.exit('::error::SIGN_PASSWORD must have at least 20 characters')
    key, cert = make(p)
    with open(sys.argv[1], 'wb') as f: f.write(pkcs12.serialize_key_and_certificates(b'bosla', key, cert, None, BestAvailableEncryption(p.encode())))
