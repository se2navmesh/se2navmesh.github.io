"""Assets of the coverage viewer: a light scan model and both navigation meshes, split into connected regions.

    make_regions.py SCAN.obj SE2_POLYFIELD.bin CLASSIC_POLYFIELD.bin OUT.bin [faces]

The polygon graphs come from se2_navmesh_ros/launch/map_input_polygon_export.launch, once with
num_yaw_layers_pi:=20 and once with 0 (classical NavMesh). Needs numpy, scipy and fast-simplification."""
import json
import sys

import fast_simplification
import numpy as np
from scipy.spatial import cKDTree

from pack import index_type, write_pack

POLY = np.dtype([("ref", "<u8"), ("fv", "<u4"), ("vc", "<u4"), ("fn", "<u4"), ("nc", "<u4"), ("mask", "<u4"), ("area", "<u2"),
                 ("flags", "<u2"), ("tile", "<i4"), ("tp", "<i4"), ("c", "<f4", 3)])
LINK = np.dtype([("poly", "<u4"), ("ref", "<u8"), ("edge", "<u4"), ("portal", "<f4", 6)])


def load_graph(path):
    b = open(path, "rb").read()
    assert b[:8] == b"SE2POLY1"
    _, _, bits, nv, npoly, ni, nn = np.frombuffer(b, "<u4", 7, 8).tolist()
    o = 44
    v = np.frombuffer(b, "<f4", nv * 3, o).reshape(-1, 3); o += nv * 12
    p = np.frombuffer(b, POLY, npoly, o); o += npoly * POLY.itemsize
    i = np.frombuffer(b, "<u4", ni, o); o += ni * 4
    return bits, v, p, i, np.frombuffer(b, LINK, nn, o)


def regions(bits, polys, links):
    """Rank of the connected region of each polygon, unsorted. With headings, two polygons connect at a shared
    heading and one polygon connects its neighbouring headings."""
    layers = max(1, bits)
    parent = list(range(len(polys) * layers))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    full = (1 << layers) - 1
    mask = [int(m) if bits else full for m in polys["mask"]]
    for i, p in enumerate(polys):
        if bits:
            for l in range(bits):
                k = (l + 1) % bits
                if mask[i] >> l & 1 and mask[i] >> k & 1:
                    parent[find(i * bits + l)] = find(i * bits + k)
        for j in links["poly"][p["fn"]:p["fn"] + p["nc"]].tolist():
            for l in range(layers):
                if mask[i] & mask[j] and mask[i] >> l & 1 and mask[j] >> l & 1:
                    parent[find(i * layers + l)] = find(j * layers + l)
    return [find(i * layers + next(l for l in range(layers) if mask[i] >> l & 1)) for i in range(len(polys))], mask, full


def surface(path, lo, step):
    bits, v, polys, idx, links = load_graph(path)
    label, mask, full = regions(bits, polys, links)
    rings = [v[idx[p["fv"]:p["fv"] + p["vc"]]] for p in polys]
    area = np.array([np.linalg.norm(sum(np.cross(q[k] - q[0], q[k + 1] - q[0]) for k in range(1, len(q) - 1))) / 2 for q in rings])
    size = {}
    for l, a in zip(label, area):
        size[l] = size.get(l, 0.0) + float(a)
    order = sorted(size, key=size.get, reverse=True)
    rank = {l: min(k, 255) for k, l in enumerate(order)}
    pos, tri, edge, vr, vs, n = [], [], [], [], [], 0
    for q, l, m in zip(rings, label, mask):
        k = len(q)
        pos.append(q)
        up = np.cross(q[1] - q[0], q[2] - q[0])[2] > 0
        for a in range(1, k - 1):
            tri += [n, n + a, n + a + 1] if up else [n, n + a + 1, n + a]
        for a in range(k):
            edge += [n + a, n + (a + 1) % k]
        vr += [rank[l]] * k
        vs += [1 if m == full else 0] * k
        n += k
    q = np.round((np.concatenate(pos) - lo) / step).clip(0, 65535).astype(np.uint16)
    t = index_type(n)
    stats = dict(polygons=len(polys), area=round(float(area.sum()), 2), regions=[round(size[l], 2) for l in order[:40]], count=len(order))
    return dict(pos=q, tri=np.array(tri, t), edge=np.array(edge, t), rank=np.array(vr, np.uint8), safe=np.array(vs, np.uint8)), stats


def read_obj(path):
    v, f = [], []
    with open(path) as src:
        for line in src:
            if line.startswith("v "):
                v.append(line.split()[1:4])
            elif line.startswith("f "):
                f.append([t.split("/")[0] for t in line.split()[1:4]])
    return np.array(v, np.float32), np.array(f, np.int64) - 1


def light_model(v, f, faces):
    """Weld, simplify and quantise a scan."""
    _, first, inv = np.unique(np.round(v / 0.002).astype(np.int64), axis=0, return_index=True, return_inverse=True)
    v, f = v[first], inv.ravel()[f]
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]
    v, f = fast_simplification.simplify(v, f.astype(np.int32), target_count=min(faces, len(f)), agg=5)
    size = np.linalg.norm(np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]), axis=1) / 2
    used, i = np.unique(f[size > 1e-4], return_inverse=True)
    return v[used], i.reshape(-1, 3)


def dollhouse(v, f, path, reach=1.1, below=0.5, above=1.35):
    """Keep the scan only around the walkable floor and cut the walls at chest height, so that one can look in."""
    _, mv, polys, idx, _ = load_graph(path)
    pts = []
    for p in polys:
        q = mv[idx[p["fv"]:p["fv"] + p["vc"]]]
        for a in range(1, len(q) - 1):
            n = int(np.ceil(max(np.linalg.norm(q[a] - q[0]), np.linalg.norm(q[a + 1] - q[0]), 0.01) / 0.3))
            s, t = np.meshgrid(np.arange(n + 1) / n, np.arange(n + 1) / n)
            k = s + t <= 1
            pts.append(q[0] + s[k][:, None] * (q[a] - q[0]) + t[k][:, None] * (q[a + 1] - q[0]))
    pts = np.concatenate(pts)
    pts = pts[np.unique(np.round(pts / 0.15).astype(int), axis=0, return_index=True)[1]]
    # height bands: a vertex stays if some floor point lies within reach and in its band
    keep = np.zeros(len(v), bool)
    for z in np.arange(pts[:, 2].min() - 0.1, pts[:, 2].max() + 0.2, 0.2):
        level = pts[(pts[:, 2] >= z) & (pts[:, 2] < z + 0.2)]
        todo = np.flatnonzero(~keep & (v[:, 2] > z - below) & (v[:, 2] < z + 0.2 + above))
        if len(level) and len(todo):
            keep[todo[cKDTree(level[:, :2]).query(v[todo, :2], distance_upper_bound=reach)[0] < reach]] = True
    return v, f[keep[f].all(1)]


def main():
    scan, se2, classic, out = sys.argv[1:5]
    faces = int(sys.argv[5]) if len(sys.argv) > 5 else 45000
    v, f = light_model(*dollhouse(*read_obj(scan), se2), faces)
    lo, hi = v.min(0) - 0.5, v.max(0) + 0.5
    step = float((hi - lo).max() / 65000)
    arrays = dict(clayPos=np.round((v - lo) / step).astype(np.uint16), clayTri=f.astype(index_type(len(v))))
    meta = {}
    for name, path in (("se2", se2), ("classic", classic)):
        part, meta[name] = surface(path, lo, step)
        arrays.update({name + k[0].upper() + k[1:]: a for k, a in part.items()})
    size = write_pack(out, arrays, lo=[round(float(x), 5) for x in lo], step=step, **meta)
    print(out, f"{size / 1000:.0f} kB", len(f), "faces", json.dumps(meta))


if __name__ == "__main__":
    main()
