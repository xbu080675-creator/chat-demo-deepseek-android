import hashlib
import importlib.util
import io
from pathlib import Path
import tarfile
import tempfile
import unittest
import zipfile

spec = importlib.util.spec_from_file_location("pack", Path(__file__).with_name("pack-android-runtime.py"))
pack = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pack)

class PackTests(unittest.TestCase):
    def fixture(self, rows, check):
        with tempfile.TemporaryDirectory() as d:
            source = Path(d) / "root.tar.gz"
            dest = Path(d) / "root.zip"
            with tarfile.open(source, "w:gz") as t:
                for name, kind, value in rows:
                    info = tarfile.TarInfo(name)
                    info.type = kind
                    info.mode = 0o4755
                    if kind == tarfile.REGTYPE:
                        info.size = len(value)
                        t.addfile(info, io.BytesIO(value))
                    else:
                        info.linkname = value
                        t.addfile(info)
            check(source, dest)

    def test_payload_and_manifest(self):
        def check(source, dest):
            pack.pack(source, dest)
            with zipfile.ZipFile(dest) as z:
                self.assertEqual(z.namelist()[0], "__manifest.tsv")
                header, body = z.read("__manifest.tsv").split(b"\n", 1)
                self.assertEqual(header.split(b"\t")[1], hashlib.sha256(body).hexdigest().encode())
                self.assertIn(b"f\t700\tusr/bin/node\t3\t", body)
                self.assertIn(b"s\t0\tbin\tusr/bin\t", body)
                self.assertIn(b"h\t0\tusr/bin/node2\tusr/bin/node\t", body)
                self.assertEqual(z.read("usr/bin/node"), b"abc")
                self.assertIn("opt/chatdemo/android-check/smoke.mjs", z.namelist())
                self.assertIn("opt/chatdemo/android-check/real-probe.mjs", z.namelist())
                self.assertNotIn("etc/hostname", z.namelist())
        self.fixture([("usr/bin/node", tarfile.REGTYPE, b"abc"),
                      ("bin", tarfile.SYMTYPE, "usr/bin"),
                      ("usr/bin/node2", tarfile.LNKTYPE, "usr/bin/node"),
                      ("etc/hostname", tarfile.REGTYPE, b"host")], check)

    def test_reject_invalid(self):
        for rows in [
            [("../outside", tarfile.REGTYPE, b"x")],
            [("a", tarfile.SYMTYPE, "../outside")],
            [("a", tarfile.SYMTYPE, "usr"), ("a/file", tarfile.REGTYPE, b"x")],
            [("a", tarfile.LNKTYPE, "missing")],
            [("a", tarfile.REGTYPE, b"x"), ("./a", tarfile.REGTYPE, b"x")],
            [("a", tarfile.FIFOTYPE, "")],
        ]:
            with self.subTest(rows=rows):
                with self.assertRaises(ValueError):
                    self.fixture(rows, pack.pack)

if __name__ == "__main__":
    unittest.main()
