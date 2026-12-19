"""Read an EPUB 2/3 raster cover without extracting archive paths to disk."""
import posixpath
import resource
import sys
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree
from zipfile import ZipFile


def read_entry(book, name, limit):
    with book.open(name) as entry:
        data = entry.read(limit + 1)
    if len(data) > limit:
        raise ValueError("EPUB entry too large")
    return data


def read_xml(book, name):
    data = read_entry(book, name, 2 * 1024 * 1024)
    if b"<!ENTITY" in data:
        raise ValueError("Unsupported entity declaration")
    return ElementTree.fromstring(data)


def cover(book):
    container = read_xml(book, "META-INF/container.xml")
    package = container.find(".//{*}rootfile").attrib["full-path"]
    root = read_xml(book, package)
    meta = root.find(".//{*}meta[@name='cover']")
    cover_id = meta.get("content") if meta is not None else None
    images = [i for i in root.findall("./{*}manifest/{*}item")
              if i.get("media-type") in ("image/jpeg", "image/png", "image/webp")]
    for image in images:
        if ("cover-image" in image.get("properties", "").split()
                or (cover_id and image.get("id") == cover_id)):
            break
    else:
        image = next(i for i in images if "cover" in posixpath.basename(i.get("href", "")).lower())

    href = unquote(urlsplit(image.attrib["href"]).path)
    name = posixpath.normpath(posixpath.join(posixpath.dirname(package), href))
    data = read_entry(book, name, 16 * 1024 * 1024)
    if not (data.startswith((b"\xff\xd8\xff", b"\x89PNG\r\n\x1a\n"))
            or (data.startswith(b"RIFF") and data[8:12] == b"WEBP")):
        raise ValueError("Unsupported cover format")
    return data


resource.setrlimit(resource.RLIMIT_AS, (192 << 20, 192 << 20))
with ZipFile(sys.argv[1]) as archive:
    sys.stdout.buffer.write(cover(archive))
