"""Build a local viewer cache from unmodified DJI STEP files. No model is bundled.
Requires numpy and cadquery-ocp-novtk==8.0.1.1.0. See README.md for input files.
"""

import hashlib
import os
import struct
import sys
import zlib
from importlib.metadata import version
from pathlib import Path

import numpy as np
from OCP.BRep import BRep_Tool
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.STEPControl import STEPControl_Reader
from OCP.TopAbs import TopAbs_FACE, TopAbs_REVERSED, TopAbs_SHELL
from OCP.TopExp import TopExp_Explorer
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS, TopoDS_Iterator


def items(shape, k):
    it = TopExp_Explorer(shape, k)
    while it.More():
        yield it.Current()
        it.Next()


def children(shape):
    it = TopoDS_Iterator(shape)
    while it.More():
        yield it.Value()
        it.Next()


def tessellate(model, path):
    sr = STEPControl_Reader()
    print("Reading", path, sr.ReadFile(str(path)), flush=True)
    sr.TransferRoots()
    shape = sr.OneShape()
    print(
        "roots",
        sr.NbShapes(),
        "children",
        len(list(children(shape))),
        "shells",
        len(list(items(shape, TopAbs_SHELL))),
        flush=True,
    )
    BRepMesh_IncrementalMesh(shape, 0.18, False, 0.36, True)
    out = []
    info = []
    verts = []
    idx = 0
    for component, part in enumerate(children(shape) if model == "m4" else [shape]):
        for shell_id, s in enumerate(items(part, TopAbs_SHELL)):
            for f in items(s, TopAbs_FACE):
                loc = TopLoc_Location()
                tri = BRep_Tool.Triangulation_s(TopoDS.Face(f), loc)
                if not tri:
                    continue
                tr = loc.Transformation()
                v = np.array(
                    [
                        tri.Node(i + 1).Transformed(tr).Coord()
                        for i in range(tri.NbNodes())
                    ],
                    dtype="f",
                )
                t = (
                    np.array(
                        [tri.Triangle(i + 1).Get() for i in range(tri.NbTriangles())],
                        dtype="i",
                    )
                    - 1
                )
                if not len(t):
                    continue
                if f.Orientation() == TopAbs_REVERSED:
                    t = t[:, ::-1]
                verts.append(v)
                out.append(t + idx)
                idx += len(v)
                info.append([component, shell_id, len(v), len(t)])
    print("totals", len(out), idx, flush=True)
    return np.vstack(verts), np.vstack(out), np.array(info)


def groups(v, t, info):
    ia = ib = 0
    for i, rows in enumerate(
        np.split(
            info, np.nonzero((np.diff(info[:, :2], axis=0) != 0).any(axis=1))[0] + 1
        )
    ):
        na, nb = rows[:, 2:4].sum(axis=0)
        yield i, rows[0, 0], v[ia : ia + na], t[ib : ib + nb] - ia, rows
        ia += na
        ib += nb


# Shell indices come from the two exact STEP revisions below. Do not reuse for
# other versions without rechecking shell order, optical windows and pivots.
# Target joint: 0 airframe, 1 yaw carrier, 2 roll bracket, 3 pitch camera.
def part(m, i):
    if m == "m4":
        if i >= 88:
            return None
        if i in (26, 27) or 61 <= i <= 66:
            return 3, (6 if i >= 61 else 4 if i == 26 else 3)
        if 28 <= i <= 31:
            return 2, (3 if i == 28 else 4)
        if i in (19, 32) or 33 <= i <= 60:
            return 1, 3
        if i >= 67:
            return 0, 6
        return 0, (
            0
            if i < 5
            else 1
            if i == 5
            else 4
            if i == 10
            else 3
            if i in (11, 17, 18)
            else 2
        )
    if i in range(94, 98):
        return None
    if i in (91, 93) or i in range(238, 244):
        return 3, (6 if i >= 238 else 4 if i == 91 else 3)
    if 85 <= i <= 90:
        return 2, 4
    if i in (82, 83, 84):
        return 1, 3
    if i in (33, 34, 53, 55, 63, 216):
        return 0, 6
    if (
        i in (4, 32, 46, 41)
        or 102 <= i <= 111
        or 152 <= i <= 163
        or 165 <= i <= 174
        or 180 <= i <= 191
    ):
        return 0, 3
    if i in (13, 51, 18, 62):
        return 0, 1
    if i in (16, 57, 28, 59, 26, 61, 36, 74, 35, 75, 37, 77, 39, 73, 251):
        return 0, 4
    if i in (29, 58, 27, 60, 19, 20, 65, 66, 22, 64, 137, 223):
        return 0, 3
    return 0, 0


def pack(m, mesh):
    sets = [[] for k in range(4)]
    for i, k, v, t, info in groups(*mesh):
        sel = part(m, i)
        if not sel:
            continue
        group, mat = sel
        v = v.copy()
        v[:, [0, 2]] *= -1
        v -= [0, 55, 57.6] if m == "m3" else [0, 72, 15.05]
        # Collapse sub-millimetre details, but keep vertices split along hard edges.
        scale = 0.29 if group else 0.5
        cell = np.rint(v / scale).astype("int64")
        key = cell[:, 0] * 100000000 + cell[:, 1] * 10000 + cell[:, 2]
        _, idx = np.unique(key, return_inverse=True)
        idx = idx.reshape(-1)
        avg = (
            np.stack([np.bincount(idx, col) for col in v.T], axis=1)
            / np.bincount(idx)[:, None]
        )
        a, b, c = avg[idx[t]].transpose(1, 0, 2)
        n = np.cross(b - a, c - a)
        keep = np.linalg.norm(n, axis=1) > 0.0005
        t = t[keep]
        n = n[keep]
        if not len(t):
            continue
        normals = np.zeros_like(v, dtype="float64")
        for col in t.T:
            np.add.at(normals, col, n)
        normals /= np.maximum(np.linalg.norm(normals, axis=1)[:, None], 1e-12)
        bins = np.rint(normals * 3).astype("int64")
        key = idx * 1000 + bins[:, 0] * 100 + bins[:, 1] * 10 + bins[:, 2]
        _, ids, remap = np.unique(
            key[t.ravel()], return_index=True, return_inverse=True
        )
        vert = t.ravel()[ids]
        v = avg[idx[vert]]
        ix = remap.reshape(-1, 3)
        norms = np.zeros_like(v)
        for col in ix.T:
            np.add.at(norms, col, n)
        norms /= np.maximum(np.linalg.norm(norms, axis=1)[:, None], 1e-12)
        sets[group].append(
            (
                np.round(v * 100).astype("<i2"),
                np.round(norms * 127).astype("i1"),
                np.full(len(v), mat, "u1"),
                ix,
            )
        )
    data = bytearray(b"CAD" + m[1].encode())
    for items in sets:
        offset = 0
        indices = []
        for v, n, c, t in items:
            indices.append(t + offset)
            offset += len(v)
        t = np.vstack(indices).astype("<u4")
        data.extend(struct.pack("<II", offset, t.size))
        for col in range(3):
            data.extend(np.concatenate([it[col] for it in items]).tobytes())
        data.extend(t.tobytes())
        print(m, offset, len(t))
    out = zlib.compress(data, 5)
    print("bytes", len(data), len(out))
    return out


files = {
    "de79cbf30f672725c650daa17389fb9c7dfaf455885b007413defc6d39d89502": "m3",
    "cfc40dc334ea627e72990e207f67b0865e5c276f14bd3ff3723ff3ff6389b99c": "m4",
}


def main():
    if len(sys.argv) < 2:
        raise SystemExit(
            "Supply the path(s) to dji_m3td.stp or DJI_Matrice_4D_Series.stp"
        )
    if version("cadquery-ocp-novtk") != "8.0.1.1.0":
        raise SystemExit("Expected cadquery-ocp-novtk 8.0.1.1.0")
    cache = Path(os.environ["LOCALAPPDATA"]) / "KMZViewer" / "airframes"
    cache.mkdir(parents=True, exist_ok=True)
    for file in sys.argv[1:]:
        path = Path(file)
        with path.open("rb") as source:
            model = files.get(hashlib.file_digest(source, "sha256").hexdigest())
        if not model:
            raise SystemExit("Unsupported STEP revision: " + file)
        mesh = tessellate(model, path)
        if len(mesh[2]) != ({"m3": 8816, "m4": 19325}[model]):
            raise SystemExit("Unexpected CAD face count")
        data = pack(model, mesh)
        dest = cache / (model[1] + "TD.cad")
        temp = dest.with_suffix(".tmp")
        temp.write_bytes(data)
        temp.replace(dest)
        print(dest)


if __name__ == "__main__":
    main()
