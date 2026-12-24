"""Data of the planning figures: example paths of four planners and the success and SPC curves of the benchmark.

    make_tasks.py RUNS_DIR CURVES.json OUT.json

RUNS_DIR holds one text file per run, tTASK_pPLANNER_RUN.txt: "found time_ms length cost" and then the poses
x y z yaw. The run with the median cost is shown. Poses are timed with the robot's speed limits."""
import glob
import json
import math
import sys

NAMES = {3: "ASA", 0: "RRT-SE2NM", 1: "RRT*-SE2NM", 2: "PRM-SE2NM"}
V_LONG, V_LAT, OMEGA = 0.5, 0.1, 0.5
wrap = lambda a: math.atan2(math.sin(a), math.cos(a))


def seconds(p, q):
    dx, dy, dz = (q[k] - p[k] for k in range(3))
    d, turn, move, n, t = math.sqrt(dx * dx + dy * dy + dz * dz), wrap(q[3] - p[3]), math.atan2(dy, dx), 10, 0.0
    for k in range(n):
        a = move - (p[3] + turn * k / n)
        t += d / n * (abs(math.cos(a)) / V_LONG + abs(math.sin(a)) / V_LAT)
    return t + abs(turn) / OMEGA


def run(path):
    lines = open(path).read().split("\n")
    head = [float(v) for v in lines[0].split()]
    return head, [[float(v) for v in l.split()] for l in lines[1:] if l.strip()]


def main():
    curves, out = json.load(open(sys.argv[2]))["tasks"], []
    for t in range(1, 6):
        paths = {}
        for p, name in NAMES.items():
            runs = [run(f) for f in glob.glob(f"{sys.argv[1]}/t{t}_p{p}_*.txt")]
            ok = sorted((r for r in runs if r[0][0] == 1), key=lambda r: r[0][3])
            if not ok:
                print("no run yet", t, name)
                continue
            head, pts = ok[len(ok) // 2]
            at = [0.0]
            for a, b in zip(pts, pts[1:]):
                at.append(at[-1] + seconds(a, b))
            k = head[3] / at[-1]
            keep, unwrapped = [], pts[0][3]
            for i, q in enumerate(pts):
                if i:
                    unwrapped += wrap(q[3] - pts[i - 1][3])
                keep.append([round(q[0], 3), round(q[1], 3), round(q[2], 3), round(unwrapped, 3), round(at[i] * k, 2)])
            paths[name] = dict(cost=round(head[3], 2), found=[len(ok), len(runs)], poses=keep)
            print(t, name, "cost", round(head[3], 2), "timed", round(at[-1], 2), "found", len(ok), "of", len(runs), "range", [round(r[0][3], 1) for r in ok])
        c = {}
        for name, (x, sr, x2, spc) in curves[str(t)]["curves"].items():
            c[name] = [[round(v, 2) for v in x], [round(v, 3) for v in sr], [round(v, 3) for v in spc]]
            assert all(abs(a - b) < 1e-6 for a, b in zip(x, x2)), name
        out.append(dict(paths=paths, curves=c))
    json.dump(out, open(sys.argv[3], "w"), separators=(",", ":"))


if __name__ == "__main__":
    main()
