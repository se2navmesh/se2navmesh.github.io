"""Small container for the page's 3D assets: u32 header length, JSON header, then raw little-endian arrays.

The header lists every array as name: [dtype, byte offset, length]; static/js/pack.js reads it."""
import json
import struct

import numpy as np

NAMES = {"uint8": "u8", "uint16": "u16", "uint32": "u32", "int16": "i16", "float32": "f32"}


def write_pack(path, arrays, **meta):
    head, blobs, at = dict(meta, arrays={}), [], 0
    for name, a in arrays.items():
        a = np.ascontiguousarray(a)
        raw = a.tobytes()
        head["arrays"][name] = [NAMES[a.dtype.name], at, int(a.size)]
        raw += b"\0" * (-len(raw) % 4)
        blobs.append(raw)
        at += len(raw)
    text = json.dumps(head, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<I", len(text)) + text + b"".join(blobs))
    return 4 + len(text) + at


def index_type(n):
    return np.uint16 if n < 65536 else np.uint32
