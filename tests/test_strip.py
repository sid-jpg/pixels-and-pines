import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from strip import strip_tree  # noqa: E402
from test_clean import sample  # noqa: E402


class StripTreeTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)

    def write(self, name, data):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return path

    def test_cleans_images_wherever_they_are_and_however_they_are_named(self):
        names = ["photos/a.jpg", "photos/trips/b.JPG", "photos/c.jfif", "stray-at-top.png", "photos/wrong.png"]
        for name in names:
            kind = "PNG" if name == "stray-at-top.png" else "JPEG"
            self.write(name, sample(kind))
        changed, problems = strip_tree(self.root)
        self.assertEqual(sorted(changed), sorted(names))
        self.assertEqual(problems, [])
        for name in names:
            self.assertNotIn(b"SECRET", (self.root / name).read_bytes())
        self.assertEqual(strip_tree(self.root), ([], []))  # nothing left to do

    def test_reports_what_it_cannot_clean_and_leaves_it_alone(self):
        bad = {"photos/iphone.heic": b"....ftypheic", "photos/clip.mp4": b"....ftypmp4",
               "photos/broken.jpg": sample("JPEG")[:-40], "photos/notes.txt": b"hello"}
        for name, data in bad.items():
            self.write(name, data)
        self.write("photos/README.md", b"how to add photos")
        self.write("site/app.js", b"// code")
        changed, problems = strip_tree(self.root)
        self.assertEqual(changed, [])
        self.assertEqual(sorted(name for name, _ in problems), sorted(bad))
        for name, data in bad.items():
            self.assertEqual((self.root / name).read_bytes(), data)

    def test_ignores_git_internals(self):
        original = sample("JPEG")
        path = self.write(".git/objects/photo.jpg", original)
        self.assertEqual(strip_tree(self.root), ([], []))
        self.assertEqual(path.read_bytes(), original)


if __name__ == "__main__":
    unittest.main()
