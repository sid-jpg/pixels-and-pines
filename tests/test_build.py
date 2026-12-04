import contextlib
import io
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from build import build  # noqa: E402
from clean import clean  # noqa: E402
from test_clean import sample  # noqa: E402

BASE = "https://example.invalid/commit/photos"


class FullSizePhotoTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.photos = Path(folder.name) / "photos"
        self.out = Path(folder.name) / "dist"
        self.photos.mkdir()
        self.dirty = sample("JPEG")
        self.clean = clean(self.dirty)
        (self.photos / "already clean.jpg").write_bytes(self.clean)
        (self.photos / "dirty.jpg").write_bytes(self.dirty)

    def run_build(self, originals=None):
        with contextlib.redirect_stdout(io.StringIO()):
            data, skipped = build(self.photos, self.out, self.photos / "none.json", originals)
        self.assertEqual(skipped, [])
        return {photo["name"]: photo["src"] for photo in data["photos"]}

    def published(self):
        return {path.name: path.read_bytes() for path in (self.out / "photos").iterdir()}

    def test_without_an_address_every_photo_is_copied_cleaned(self):
        sources = self.run_build()
        self.assertEqual(sources["already clean.jpg"], "photos/already%20clean.jpg")
        self.assertEqual(sources["dirty.jpg"], "photos/dirty.jpg")
        self.assertEqual(self.published(), {"already clean.jpg": self.clean, "dirty.jpg": self.clean})

    def test_only_clean_files_are_linked_from_the_repository(self):
        sources = self.run_build(BASE + "/")
        self.assertEqual(sources["already clean.jpg"], BASE + "/already%20clean.jpg")
        self.assertEqual(sources["dirty.jpg"], "photos/dirty.jpg")
        self.assertEqual(self.published(), {"dirty.jpg": self.clean})
        self.assertEqual(len(list((self.out / "previews").iterdir())), 4)


if __name__ == "__main__":
    unittest.main()
