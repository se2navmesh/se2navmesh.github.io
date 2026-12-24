"""Asset of the online update replay: the local mesh tiles of a recorded walk, stored only when they change.

    make_walk.py WALK.pkl OUT.bin

WALK.pkl holds what the online mapping pipeline published during a replayed recording: mesh tiles over time and
the base pose. Time is cut into frames of FRAME seconds; a frame lists the tiles whose geometry changed in it."""
import math
import pickle
import sys

import numpy as np

from pack import write_pack

FRAME, STEP, POSE_DT = 1.0, 0.01, 0.2
BASE = 0.583  # height of the base frame above the ground while walking, metres


def main():
    data = pickle.load(open(sys.argv[1], "rb"))
    events = [e for e in data["ev"] if e[1] != "lines"]
    t0, end = events[0][0], events[-1][0]
    frames = int(math.ceil((end - t0) / FRAME)) + 1
    now, last, table = {}, {}, {}
    writes = [{} for _ in range(frames)]
    for t, tiles in events:
        for key, _, pts in tiles:
            q = np.round(np.asarray(pts, np.float64).reshape(-1, 3) / STEP).astype(np.int16)
            now[key] = q
            writes[int((t - t0) / FRAME)][key] = q
    # vertex numbers restart in every tile, so they fit one byte
    fstart, wtile, wvert, wtri, pos, tri = [0], [], [], [], [], []
    for f in writes:
        for key, q in f.items():
            raw = q.tobytes()
            if last.get(key, b"") == raw:
                continue
            last[key] = raw
            tid = table.setdefault(key, len(table))
            v, i = np.unique(q, axis=0, return_inverse=True) if len(q) else (q, np.zeros(0, int))
            i = i.reshape(-1, 3)
            i = i[(i[:, 0] != i[:, 1]) & (i[:, 1] != i[:, 2]) & (i[:, 0] != i[:, 2])]
            wtile.append(tid); wvert.append(len(v)); wtri.append(len(i)); pos.append(v); tri.append(i)
        fstart.append(len(wtile))
    P = np.array(data["poses"], float)
    P = P[np.argsort(P[:, 0])]
    P[:, 0] -= t0
    grid = np.arange(0, end - t0 + POSE_DT, POSE_DT).clip(P[0, 0], P[-1, 0])
    yaw = np.unwrap(np.arctan2(2 * (P[:, 7] * P[:, 6] + P[:, 4] * P[:, 5]), 1 - 2 * (P[:, 5] ** 2 + P[:, 6] ** 2)))
    smooth = np.hanning(9)[1:-1] / np.hanning(9)[1:-1].sum()
    poses = np.stack([np.convolve(np.pad(np.interp(grid, P[:, 0], c), 3, "edge"), smooth, "valid")
                      for c in (P[:, 1], P[:, 2], P[:, 3] - BASE, yaw)], 1).astype(np.float32)
    assert max(wvert) < 256
    keys = np.array(list(table), np.int16).reshape(-1, 3)
    size = write_pack(sys.argv[2], dict(frame=np.array(fstart, np.uint32), tile=np.array(wtile, np.uint16), verts=np.array(wvert, np.uint16),
                                       tris=np.array(wtri, np.uint16), pos=np.concatenate(pos).astype(np.int16),
                                       tri=np.concatenate(tri).astype(np.uint8), key=keys, pose=poses),
                      step=STEP, frameDt=FRAME, poseDt=POSE_DT, duration=round(end - t0, 1), tiles=len(table))
    print(f"{size / 1e6:.2f} MB", frames, "frames", len(wtile), "tile writes", len(table), "tiles", sum(wvert), "verts", sum(wtri), "tris")
    print("per frame", np.percentile(np.diff(fstart), [5, 50, 95, 100]), "max verts per tile", max(wvert))


if __name__ == "__main__":
    main()
