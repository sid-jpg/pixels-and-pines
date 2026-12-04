import io
import sys
import unittest
from pathlib import Path

from PIL import Image, ImageCms
from PIL.PngImagePlugin import PngInfo

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
from clean import EXIF_IFD, clean  # noqa: E402

GPS_IFD = 0x8825


def sample(kind, **options):
    image = Image.new("RGB", (64, 48))
    image.putdata([(x * 4, y * 5, (x * y) % 256) for y in range(48) for x in range(64)])
    exif = Image.Exif()
    exif[0x010F] = "Acme"
    exif[0x0110] = "Phone 9"
    exif[0x0112] = 6
    exif[0x013B] = "SECRET-OWNER"
    exif[EXIF_IFD] = {0x9003: "2024:05:01 06:30:00", 0x8827: 100, 0xA431: "SECRET-SERIAL"}
    exif[GPS_IFD] = {1: "N", 2: (51.0, 30.0, 0.0)}
    out = io.BytesIO()
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    image.save(out, kind, exif=exif, icc_profile=profile, **options)
    return out.getvalue()


def png_sample():
    text = PngInfo()
    text.add_text("Comment", "SECRET-COMMENT")
    return sample("PNG", pnginfo=text)


class CleanTests(unittest.TestCase):
    def check(self, original):
        cleaned = clean(original)
        self.assertNotIn(b"SECRET", cleaned)
        with Image.open(io.BytesIO(original)) as before, Image.open(io.BytesIO(cleaned)) as after:
            self.assertEqual(before.size, after.size)
            self.assertEqual(before.tobytes(), after.tobytes())  # pixels untouched
            self.assertEqual(before.info.get("icc_profile"), after.info.get("icc_profile"))
            exif = after.getexif()
            self.assertEqual(dict(exif.get_ifd(GPS_IFD)), {})
            self.assertEqual(exif[0x0112], 6)
            self.assertEqual(exif[0x0110], "Phone 9")
            self.assertEqual(exif.get_ifd(EXIF_IFD)[0x9003], "2024:05:01 06:30:00")
        self.assertEqual(clean(cleaned), cleaned)  # a second run changes nothing

    def test_jpeg(self):
        self.check(sample("JPEG", quality=90, comment=b"SECRET-COMMENT"))

    def test_progressive_jpeg_with_appended_video(self):
        self.check(sample("JPEG", progressive=True) + b"SECRET-MOTION-VIDEO")

    def test_png(self):
        self.check(png_sample())

    def test_webp(self):
        self.check(sample("WEBP", lossless=True, xmp=b"<x>SECRET-XMP</x>"))

    def test_refuses_what_it_cannot_read(self):
        for bad in (b"not an image", sample("JPEG")[:-40]):
            with self.assertRaises(Exception):
                clean(bad)


if __name__ == "__main__":
    unittest.main()
