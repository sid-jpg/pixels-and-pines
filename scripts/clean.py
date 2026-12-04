"""Remove private metadata from photos without re-encoding a single pixel.

Everything is dropped (GPS, serial numbers, owner names, comments, XMP, IPTC,
embedded thumbnails, motion-photo video) except the colour profile and the
camera settings listed below.
"""
import io
import struct
import zlib

from PIL import Image

Image.MAX_IMAGE_PIXELS = 250_000_000  # phones now shoot up to 200 MP

EXIF_IFD = 0x8769
# Make, Model, Orientation
SAFE_MAIN = (0x010F, 0x0110, 0x0112)
# Exposure time, f-number, ISO, date taken, focal length, 35mm focal length, lens model
SAFE_SUB = (0x829A, 0x829D, 0x8827, 0x9003, 0x920A, 0xA405, 0xA434)


def safe_exif(data):
    """Return a new EXIF block (starting 'Exif\\0\\0') holding only safe tags, or b''."""
    with Image.open(io.BytesIO(data)) as image:
        source = image.getexif()
        main = {tag: source[tag] for tag in SAFE_MAIN if tag in source}
        details = source.get_ifd(EXIF_IFD)
        sub = {tag: details[tag] for tag in SAFE_SUB if tag in details}

    def pack(include_details):
        exif = Image.Exif()
        for tag, value in main.items():
            if include_details or tag == 0x0112:
                exif[tag] = value
        if include_details and sub:
            exif[EXIF_IFD] = dict(sub)
        return exif.tobytes() if len(exif) else b""

    if not main and not sub:
        return b""
    try:
        return pack(True)
    except Exception:  # a malformed value: keep only the rotation flag
        return pack(False)


def _clean_jpeg(data, exif):
    out = bytearray(b"\xff\xd8")
    if exif:
        out += b"\xff\xe1" + struct.pack(">H", len(exif) + 2) + exif
    pos = 2
    while pos < len(data):
        if data[pos] != 0xFF:
            raise ValueError("damaged JPEG")
        while data[pos + 1] == 0xFF:  # padding
            pos += 1
        marker = data[pos + 1]
        if marker == 0xD9:  # end of image: anything appended after it is discarded
            return bytes(out + b"\xff\xd9")
        length = struct.unpack(">H", data[pos + 2:pos + 4])[0]
        segment = data[pos:pos + 2 + length]
        body = segment[4:]
        pos += 2 + length

        if marker == 0xE0:
            keep = body.startswith(b"JFIF\x00")
            if keep:  # drop any thumbnail stored inside the JFIF header
                segment = b"\xff\xe0\x00\x10" + body[:12] + b"\x00\x00"
        elif marker == 0xE2:
            keep = body.startswith(b"ICC_PROFILE\x00")
        elif marker == 0xEE:
            keep = body.startswith(b"Adobe")
        else:
            keep = not (0xE0 <= marker <= 0xEF or marker == 0xFE)
        if keep:
            out += segment

        if marker == 0xDA:  # copy compressed pixel data up to the next real marker
            end = pos
            while True:
                end = data.find(b"\xff", end)
                if end < 0 or end + 1 >= len(data):
                    raise ValueError("truncated JPEG")
                following = data[end + 1]
                if following == 0x00 or 0xD0 <= following <= 0xD7:
                    end += 2
                elif following == 0xFF:
                    end += 1
                else:
                    break
            out += data[pos:end]
            pos = end
    raise ValueError("truncated JPEG")


def _png_chunk(kind, body):
    return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))


def _clean_png(data, exif):
    keep = {b"IHDR", b"PLTE", b"IDAT", b"IEND", b"tRNS", b"gAMA", b"cHRM", b"sRGB",
            b"iCCP", b"sBIT", b"bKGD", b"pHYs", b"cICP", b"acTL", b"fcTL", b"fdAT"}
    out = bytearray(data[:8])
    pos = 8
    while pos + 12 <= len(data):
        length = struct.unpack(">I", data[pos:pos + 4])[0]
        kind = data[pos + 4:pos + 8]
        chunk = data[pos:pos + 12 + length]
        pos += 12 + length
        if kind in keep:
            out += chunk
        if kind == b"IHDR" and exif:
            out += _png_chunk(b"eXIf", exif[6:])
        if kind == b"IEND":
            return bytes(out)
    raise ValueError("truncated PNG")


def _clean_webp(data, exif):
    keep = {b"VP8 ", b"VP8L", b"VP8X", b"ALPH", b"ANIM", b"ANMF", b"ICCP"}
    chunks = []
    pos = 12
    end = 8 + struct.unpack("<I", data[4:8])[0]
    if end > len(data):
        raise ValueError("truncated WebP")
    while pos + 8 <= end:
        kind = data[pos:pos + 4]
        length = struct.unpack("<I", data[pos + 4:pos + 8])[0]
        body = data[pos + 8:pos + 8 + length]
        pos += 8 + length + (length & 1)
        if kind in keep:
            chunks.append((kind, body))

    extended = any(kind == b"VP8X" for kind, _ in chunks)
    if extended:
        add_exif = exif[6:] if exif else b""
        for index, (kind, body) in enumerate(chunks):
            if kind == b"VP8X":
                flags = body[0] & ~0x0C  # clear the EXIF and XMP flags
                if add_exif:
                    flags |= 0x08
                chunks[index] = (kind, bytes([flags]) + body[1:])
        if add_exif:
            chunks.append((b"EXIF", add_exif))

    payload = b"WEBP"
    for kind, body in chunks:
        payload += kind + struct.pack("<I", len(body)) + body + b"\x00" * (len(body) & 1)
    return b"RIFF" + struct.pack("<I", len(payload)) + payload


def clean(data):
    """Return a cleaned copy of a JPEG, PNG or WebP file. Raises if unsure."""
    if data[:2] == b"\xff\xd8":
        handler = _clean_jpeg
    elif data[:8] == b"\x89PNG\r\n\x1a\n":
        handler = _clean_png
    elif data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        handler = _clean_webp
    else:
        raise ValueError("not a JPEG, PNG or WebP image")
    return handler(data, safe_exif(data))
