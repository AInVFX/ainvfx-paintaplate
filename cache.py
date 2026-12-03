"""The cache that renders leave in ComfyUI's folders, and the part of it nothing uses. Under the output folder's
paintaplate, each opening of a plate gets a folder named by its id: the plate's own files (its proxy movie, the first
frames the ingest makes), a folder for each render (v1, v2, ...), the edits' results and SAM's masks. A saved scene names
the folders it uses (its « folders ») and its plate; the page names those of the plate on screen, its plate and the
uploads it made. A plate's folder that something names keeps all but the renders nothing names; one that nothing names
goes whole, and so do the job index records that name a file that goes, so the index never offers a result it cannot give
back. With no plate on screen, the records that name no file go too: the prompt writer's answers, which a scene keeps in
its own file. Under the input folder's paintaplate, the uploads (up, and the warm-up's in warm, which it makes again)
and the blank plates of fluid shots (blank) that nothing names go too, and so do the uploads a page made over plain http,
in a plate's folder under that plate's id. An
export (inside a folder named export, or a file whose name holds « export »), what a scene's ComfyUI graph wrote when a
person ran it (a plate's graph folder), the scenes and every other file of the input folder always stay. Clearing also
removes the folders it leaves empty. Pure file work: no ComfyUI, no torch."""
import json
import os
import re

ROOT = "paintaplate"
SCENES = "scenes"
JOBS = "jobs"
UPLOADS = "up"
WARM = "warm"
BLANK = "blank"
RENDER = re.compile(r"v\d+")  # a render's folder, in a plate's folder


def is_export(path: str) -> bool:
    """Whether a file is an export: inside a folder named export, or a file whose name holds « export ». `path` is
    given from out/paintaplate, so a folder above ComfyUI that happens to be named export counts for nothing."""
    return "export" in os.path.basename(path) or "export" in path.replace(os.sep, "/").split("/")[:-1]


def stays(path: str) -> bool:
    """Whether a file under out/paintaplate always stays: an export, or what a scene's ComfyUI graph wrote when a person
    ran it, in a plate's graph folder. `path` is given from out/paintaplate."""
    return is_export(path) or path.replace(os.sep, "/").split("/")[1:-1][:1] == ["graph"]


def scenes_use(out: str) -> tuple:
    """What the saved scenes use: the folders they name, as paths under the output folder, and their plates, as paths
    under the input folder."""
    where, folders, plates = os.path.join(out, ROOT, SCENES), set(), set()
    for name in sorted(os.listdir(where)) if os.path.isdir(where) else []:
        try:
            with open(os.path.join(where, name), encoding="utf-8") as fh:
                scene = json.load(fh)
            folders.update(str(f) for f in scene.get("folders") or [])
            plates.add(str((scene.get("plate") or {}).get("path") or ""))
        except (OSError, ValueError, AttributeError):
            continue
    return folders, plates


def files_under(top: str) -> list:
    """Every file under `top`, as (path, bytes). A symbolic link is never followed nor listed."""
    found = []
    for where, dirs, names in os.walk(top):
        dirs.sort()
        found += [(p, os.path.getsize(p)) for p in (os.path.join(where, n) for n in sorted(names)) if not os.path.islink(p)]
    return found


def stale_jobs(out: str, gone=frozenset(), bare=True) -> list:
    """The job index records, as (path, bytes), that name an output file that is no longer there or is in `gone`, and
    when `bare`, those that name no output file. A record that cannot be read goes too."""
    where, found = os.path.join(out, ROOT, JOBS), []
    for name in sorted(os.listdir(where)) if os.path.isdir(where) else []:
        path = os.path.join(where, name)
        if not name.endswith(".json") or os.path.islink(path) or not os.path.isfile(path):
            continue
        try:
            with open(path, encoding="utf-8") as fh:
                record = json.load(fh)
            outputs = record.get("outputs", record) if isinstance(record, dict) else {}
            files = [os.path.normpath(os.path.join(out, str(f.get("subfolder") or ""), str(f.get("filename") or "")))
                     for o in outputs.values() if isinstance(o, dict) for k in ("images", "gifs", "video", "files") for f in (o.get(k) or [])
                     if isinstance(f, dict) and f.get("type") == "output"]
        except (ValueError, AttributeError):
            files = None
        except OSError:
            continue
        if files is None or (bare and not files) or any(f in gone or not os.path.isfile(f) for f in files):
            found.append((path, os.path.getsize(path)))
    return found


def unused_inputs(base: str, kept: set, plates: set, named) -> list:
    """The unused files under the input folder's paintaplate (`base`), as (path, bytes): the uploads and the blank plates
    that nothing names, and the uploads a page made over plain http (in a plate's folder, named after its id) whose plate
    nothing names. Every other file stays: the plates people uploaded beside them."""
    found = []
    for sub, keeps in ((UPLOADS, kept), (WARM, kept), (BLANK, kept | plates)):
        top = os.path.join(base, sub)
        if os.path.isdir(top) and not os.path.islink(top):
            found += [f for f in files_under(top) if f"{ROOT}/{sub}/{os.path.relpath(f[0], top).replace(os.sep, '/')}" not in keeps]
    for plate in sorted(os.listdir(base)) if os.path.isdir(base) else []:
        home = os.path.join(base, plate)
        if plate in (UPLOADS, WARM, BLANK) or os.path.islink(home) or not os.path.isdir(home) or named(plate):
            continue
        for name in sorted(os.listdir(home)):
            path = os.path.join(home, name)
            if re.match(rf"{re.escape(plate)}_\d+_", name) and os.path.isfile(path) and not os.path.islink(path):
                found.append((path, os.path.getsize(path)))
    return found


def unused(out: str, keep=(), inp=None) -> list:
    """The files nothing uses, as (path, bytes). keep: what the page uses, as paths from ComfyUI's folders: the folders
    of the plate on screen, its plate and its uploads. inp: the input folder, whose uploads and blank plates count too;
    none, the output folder alone."""
    folders, plates = scenes_use(out)
    kept, root, found = set(keep) | folders, os.path.join(out, ROOT), []

    def named(plate):  # a plate's folder that a scene or the page names, itself or a folder in it
        return f"{ROOT}/{plate}" in kept or any(k.startswith(f"{ROOT}/{plate}/") for k in kept)

    for plate in sorted(os.listdir(root)) if os.path.isdir(root) else []:
        home = os.path.join(root, plate)
        if plate in (SCENES, JOBS) or os.path.islink(home):
            continue
        if not os.path.isdir(home):
            found += [] if stays(plate) else [(home, os.path.getsize(home))]
            continue
        parts = [home] if not named(plate) else [os.path.join(home, e) for e in sorted(os.listdir(home))
                                                 if RENDER.fullmatch(e) and f"{ROOT}/{plate}/{e}" not in kept]
        for top in parts:
            if os.path.isdir(top) and not os.path.islink(top):
                found += [f for f in files_under(top) if not stays(os.path.relpath(f[0], root))]
    if inp:
        found += unused_inputs(os.path.join(inp, ROOT), kept, plates, named)
    return found + stale_jobs(out, {os.path.normpath(p) for p, _ in found}, bare=not keep)  # no plate on screen: the prompt writer's answers go


def rmdir_empty(path: str) -> bool:
    """Removes a folder that holds nothing: whether it did."""
    try:
        if os.path.isdir(path) and not os.path.islink(path) and not os.listdir(path):
            os.rmdir(path)
            return True
    except OSError:  # a file came in meanwhile
        pass
    return False


def clear(out: str, keep=(), inp=None) -> tuple:
    """Removes what `unused` finds, then the folders that are left empty: any under out/paintaplate, out/paintaplate
    itself among them, and under inp/paintaplate those it emptied, up to inp/paintaplate. Returns (files, bytes)."""
    found, root = unused(out, keep, inp), os.path.join(out, ROOT)
    for path, _ in found:
        os.remove(path)
    for top, _, _ in sorted(os.walk(root), key=lambda w: -len(w[0])):  # the deepest folders first
        rmdir_empty(top)
    if inp:
        base = os.path.join(inp, ROOT)
        for path, _ in found:
            folder = os.path.dirname(path)
            while (folder == base or folder.startswith(base + os.sep)) and rmdir_empty(folder):
                folder = os.path.dirname(folder)
    return len(found), sum(size for _, size in found)
