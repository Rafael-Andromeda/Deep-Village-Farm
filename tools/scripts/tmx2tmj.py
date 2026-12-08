#!/usr/bin/env python3
"""Convert a finite Tiled TMX map and its external TSX/image assets to JSON.

The converter reads directly from the original asset ZIP, embeds external TSX
metadata into the TMJ, and copies referenced tileset images without modifying
or deleting the source archive.
"""
from __future__ import annotations

import argparse
from contextlib import ExitStack
from io import BytesIO
import hashlib
import os
import json
import posixpath
import re
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET


def _int(value: str | None, default: int | None = None):
    return int(value) if value is not None else default


def _float(value: str | None, default: float | None = None):
    return float(value) if value is not None else default


def _bool(value: str | None, default: bool = True):
    if value is None:
        return default
    return value.lower() not in {"0", "false"}


def _properties(parent: ET.Element) -> list[dict]:
    node = parent.find("properties")
    if node is None:
        return []
    result = []
    for prop in node.findall("property"):
        value = prop.attrib.get("value", prop.text or "")
        typ = prop.attrib.get("type")
        if typ == "int": value = int(value)
        elif typ == "float": value = float(value)
        elif typ == "bool": value = str(value).lower() == "true"
        elif typ == "color" or typ == "file": value = str(value)
        result.append({"name": prop.attrib["name"], "type": typ or "string", "value": value})
    return result


def _image_from_tileset(archive: zipfile.ZipFile, tsx_path: str, image_node: ET.Element, output_assets: Path, map_dir: Path) -> str:
    source = image_node.attrib["source"].replace("\\", "/")
    source_path = posixpath.normpath(posixpath.join(posixpath.dirname(tsx_path), source))
    try:
        image_bytes = archive.read(source_path)
    except KeyError as exc:
        raise FileNotFoundError(f"Tileset image missing in source ZIP: {source_path}") from exc
    filename = posixpath.basename(source_path)
    output_assets.mkdir(parents=True, exist_ok=True)
    target = output_assets / filename
    if target.exists() and target.read_bytes() != image_bytes:
        # Keep same-named but distinct source images separate.
        stem, suffix = target.stem, target.suffix
        digest = hashlib.sha256(source_path.encode("utf-8")).hexdigest()[:8]
        target = output_assets / f"{stem}-{digest}{suffix}"
    target.write_bytes(image_bytes)
    return Path(os.path.relpath(target.resolve(), map_dir.resolve())).as_posix()


def _convert_tileset(archive: zipfile.ZipFile, tsx_path: str, firstgid: int, output_assets: Path, map_dir: Path) -> dict:
    root = ET.fromstring(archive.read(tsx_path))
    data = {
        "firstgid": firstgid,
        "name": root.attrib["name"],
        "tilewidth": _int(root.attrib.get("tilewidth")),
        "tileheight": _int(root.attrib.get("tileheight")),
        "tilecount": _int(root.attrib.get("tilecount")),
        "columns": _int(root.attrib.get("columns")),
        "spacing": _int(root.attrib.get("spacing"), 0),
        "margin": _int(root.attrib.get("margin"), 0),
    }
    for key in ("objectalignment", "tilerendersize", "fillmode"):
        if key in root.attrib:
            data[key] = root.attrib[key]
    image = root.find("image")
    if image is not None:
        data["image"] = _image_from_tileset(archive, tsx_path, image, output_assets, map_dir)
        data["imagewidth"] = _int(image.attrib.get("width"))
        data["imageheight"] = _int(image.attrib.get("height"))
    tiles = []
    for tile in root.findall("tile"):
        item = {"id": _int(tile.attrib.get("id"))}
        props = _properties(tile)
        if props: item["properties"] = props
        tiles.append(item)
    if tiles:
        data["tiles"] = tiles
    props = _properties(root)
    if props: data["properties"] = props
    return data


def _convert_layer(layer: ET.Element) -> dict:
    kind = layer.tag
    common = {
        "id": _int(layer.attrib.get("id")),
        "name": layer.attrib.get("name", ""),
        "opacity": _float(layer.attrib.get("opacity"), 1.0),
        "visible": _bool(layer.attrib.get("visible"), True),
        "x": _int(layer.attrib.get("x"), 0),
        "y": _int(layer.attrib.get("y"), 0),
        "offsetx": _float(layer.attrib.get("offsetx"), 0.0),
        "offsety": _float(layer.attrib.get("offsety"), 0.0),
        "parallaxx": _float(layer.attrib.get("parallaxx"), 1.0),
        "parallaxy": _float(layer.attrib.get("parallaxy"), 1.0),
    }
    props = _properties(layer)
    if props: common["properties"] = props
    if kind == "layer":
        common["type"] = "tilelayer"
        common["width"] = _int(layer.attrib.get("width"))
        common["height"] = _int(layer.attrib.get("height"))
        data_node = layer.find("data")
        if data_node is None:
            common["data"] = []
        elif data_node.attrib.get("encoding") == "csv":
            common["data"] = [int(value) for value in re.split(r"[\s,]+", (data_node.text or "").strip()) if value]
        else:
            raise ValueError(f"Unsupported tile layer encoding in {common['name']!r}; expected CSV")
        common["startx"] = _int(layer.attrib.get("startx"), 0)
        common["starty"] = _int(layer.attrib.get("starty"), 0)
    elif kind == "objectgroup":
        common["type"] = "objectgroup"
        common["draworder"] = layer.attrib.get("draworder", "topdown")
        objects = []
        for obj in layer.findall("object"):
            item = {}
            for key in ("id", "name", "type", "class", "x", "y", "width", "height", "rotation", "visible", "gid"):
                if key not in obj.attrib:
                    continue
                value = obj.attrib[key]
                if key in {"id", "gid"}: value = int(value)
                elif key in {"x", "y", "width", "height", "rotation"}: value = float(value)
                elif key == "visible": value = value.lower() not in {"0", "false"}
                item[key] = value
            if obj.find("point") is not None: item["point"] = True
            if obj.find("ellipse") is not None: item["ellipse"] = True
            polygon = obj.find("polygon")
            if polygon is not None: item["polygon"] = polygon.attrib.get("points", "")
            polyline = obj.find("polyline")
            if polyline is not None: item["polyline"] = polyline.attrib.get("points", "")
            text_node = obj.find("text")
            if text_node is not None:
                item["text"] = {"text": text_node.text or "", **text_node.attrib}
            props = _properties(obj)
            if props: item["properties"] = props
            objects.append(item)
        common["objects"] = objects
    elif kind == "imagelayer":
        common["type"] = "imagelayer"
        image = layer.find("image")
        if image is not None: common["image"] = image.attrib.get("source")
    elif kind == "group":
        common["type"] = "group"
        common["layers"] = [_convert_layer(child) for child in layer if child.tag in {"layer", "objectgroup", "imagelayer", "group"}]
    else:
        raise ValueError(f"Unsupported Tiled layer type: {kind}")
    return common


def convert(archive_path: Path, map_path: str, output_map: Path, output_assets: Path, nested_archive: str | None = None) -> dict:
    with ExitStack() as stack:
        outer_archive = stack.enter_context(zipfile.ZipFile(archive_path))
        if nested_archive:
            nested_bytes = outer_archive.read(nested_archive)
            archive = stack.enter_context(zipfile.ZipFile(BytesIO(nested_bytes)))
        else:
            archive = outer_archive
        root = ET.fromstring(archive.read(map_path))
        if root.tag != "map":
            raise ValueError("Input TMX root element is not <map>")
        if root.attrib.get("infinite", "0") == "1":
            raise ValueError("Infinite/chunked TMX maps are not supported by this converter yet")
        map_data = {
            "compressionlevel": -1,
            "height": _int(root.attrib["height"]),
            "width": _int(root.attrib["width"]),
            "tileheight": _int(root.attrib["tileheight"]),
            "tilewidth": _int(root.attrib["tilewidth"]),
            "infinite": False,
            "nextlayerid": _int(root.attrib.get("nextlayerid"), 1),
            "nextobjectid": _int(root.attrib.get("nextobjectid"), 1),
            "orientation": root.attrib.get("orientation", "orthogonal"),
            "renderorder": root.attrib.get("renderorder", "right-down"),
            "tiledversion": root.attrib.get("tiledversion", "1.10.2"),
            "type": "map",
            "version": "1.10",
            "layers": [],
            "tilesets": [],
        }
        props = _properties(root)
        if props: map_data["properties"] = props
        for child in root:
            if child.tag in {"layer", "objectgroup", "imagelayer", "group"}:
                map_data["layers"].append(_convert_layer(child))
            elif child.tag == "tileset":
                firstgid = _int(child.attrib["firstgid"])
                if "source" in child.attrib:
                    tsx_path = posixpath.normpath(posixpath.join(posixpath.dirname(map_path), child.attrib["source"].replace("\\", "/")))
                    map_data["tilesets"].append(_convert_tileset(archive, tsx_path, firstgid, output_assets, output_map.parent))
                else:
                    raise ValueError("Inline TMX tilesets are not handled by this converter yet")
        output_map.parent.mkdir(parents=True, exist_ok=True)
        output_map.write_text(json.dumps(map_data, indent=2), encoding="utf-8")
        return map_data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", required=True, type=Path, help="Original asset ZIP containing the TMX, TSX, and image files")
    parser.add_argument("--map", required=True, help="TMX path inside the ZIP")
    parser.add_argument("--out-map", required=True, type=Path, help="Destination TMJ path")
    parser.add_argument("--out-assets", required=True, type=Path, help="Destination folder for referenced tileset images")
    parser.add_argument("--nested-archive", help="Optional path of a ZIP nested inside --archive")
    args = parser.parse_args()
    data = convert(args.archive, args.map, args.out_map, args.out_assets, args.nested_archive)
    print(f"Converted {args.map}: {data['width']}x{data['height']} tiles, {len(data['layers'])} layers, {len(data['tilesets'])} embedded tilesets")


if __name__ == "__main__":
    main()
