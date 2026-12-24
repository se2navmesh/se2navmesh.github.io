"""Light model of the reconstructed surface for the replay, with the time at which each part first appears.

    make_surface.py SURFACE.npz WALK.pkl OUT.bin [faces]

SURFACE.npz holds v (n, 3) and f (m, 3). Small loose pieces are dropped. A vertex appears together with the
nearest navigation mesh tile."""
import pickle
import sys

import fast_simplification
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

from pack import index_type, write_pack


def main():
    d = np.load(sys.argv[1])
    v, f = d["v"], d["f"]
    n = len(v)
    lab = connected_components(coo_matrix((np.ones(len(f) * 2, np.int8), (np.r_[f[:, 0], f[:, 1]], np.r_[f[:, 1], f[:, 2]])), (n, n)), False)[1]
    count = np.bincount(lab[f[:, 0]])
    f = f[count[lab[f[:, 0]]] > 700]
    used, f = np.unique(f, return_inverse=True)
    v, f = v[used], f.reshape(-1, 3).astype(np.int32)
    v, f = fast_simplification.simplify(v, f, target_count=int(sys.argv[4]) if len(sys.argv) > 4 else 60000, agg=6)
    used, f = np.unique(f, return_inverse=True)
    v, f = v[used], f.reshape(-1, 3)
    data = pickle.load(open(sys.argv[2], "rb"))
    ev = [e for e in data["ev"] if e[1] != "lines"]
    first, t0 = {}, ev[0][0]
    for t, tiles in ev:
        for key, _, pts in tiles:
            if len(pts) and key not in first:
                first[key] = (t - t0, np.asarray(pts).reshape(-1, 3).mean(0))
    seen = np.array([a[0] for a in first.values()])
    tree = cKDTree(np.array([a[1][:2] for a in first.values()]))
    dist, near = tree.query(v[:, :2], k=4)
    when = seen[near].min(1)
    keep = dist[:, 0] < 2.6
    f = f[keep[f].all(1)]
    used, f = np.unique(f, return_inverse=True)
    v, f, when = v[used], f.reshape(-1, 3), when[used]
    lo = v.min(0) - 0.1
    step = float((v.max(0) - lo).max() / 65000)
    size = write_pack(sys.argv[3], dict(pos=np.round((v - lo) / step).astype(np.uint16), tri=f.astype(index_type(len(v))), when=(when / 2).round().astype(np.uint8)),
                      lo=[round(float(x), 4) for x in lo], step=step)
    print(f"{size / 1e6:.2f} MB", len(v), "verts", len(f), "faces")


if __name__ == "__main__":
    main()
