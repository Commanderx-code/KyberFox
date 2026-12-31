"""Pinned upstream sources: pins file, download, hash check, LibreWolf checkout."""
import hashlib
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import tomllib
import urllib.request
from dataclasses import dataclass
from pathlib import Path, PurePosixPath

LIBREWOLF_URL = "https://codeberg.org/librewolf/source"
# The same files as a tarball, for when Codeberg's git server is overloaded.
LIBREWOLF_ARCHIVE_URL = "https://codeberg.org/librewolf/source/archive/{commit}.tar.gz"
FETCH_TRIES = 3
FETCH_TIMEOUT_S = 90
ARCHIVE_TRIES = 10
RETRY_WAIT_S = 15
FIREFOX_URL = "https://archive.mozilla.org/pub/firefox/releases/{v}/source/firefox-{v}.source.tar.xz"
UBLOCK_URL = ("https://github.com/gorhill/uBlock/releases/download/{v}/"
              "uBlock0_{v}.firefox.signed.xpi")


class HashMismatch(Exception):
    pass


class LibreWolfMismatch(Exception):
    pass


@dataclass(frozen=True)
class Pins:
    firefox_version: str
    firefox_sha256: str
    librewolf_ref: str
    librewolf_commit: str
    librewolf_tree: str
    ublock_version: str
    ublock_sha256: str
    gx_commit: str
    one_commit: str
    kyber_build: int


def load_pins(path: Path) -> Pins:
    data = tomllib.loads(Path(path).read_text())
    return Pins(
        firefox_version=data["firefox"]["version"],
        firefox_sha256=data["firefox"]["sha256"],
        librewolf_ref=data["librewolf"]["ref"],
        librewolf_commit=data["librewolf"]["commit"],
        librewolf_tree=data["librewolf"]["tree"],
        ublock_version=data["ublock"]["version"],
        ublock_sha256=data["ublock"]["sha256"],
        gx_commit=data["kyber"]["gx_commit"],
        one_commit=data["kyber"]["one_commit"],
        kyber_build=int(data["kyber"]["build"]),
    )


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def download(url: str, dest: Path) -> None:
    """Download to a temp name, then rename, so a partial file is never kept."""
    part = dest.with_name(dest.name + ".part")
    with urllib.request.urlopen(url) as resp, open(part, "wb") as out:
        shutil.copyfileobj(resp, out)
    part.rename(dest)


def fetch_firefox(pins: Pins, workdir: Path) -> Path:
    """Return the verified Firefox tarball, downloading only if absent."""
    v = pins.firefox_version
    tarball = workdir / f"firefox-{v}.source.tar.xz"
    if not tarball.exists():
        download(FIREFOX_URL.format(v=v), tarball)
    actual = sha256_file(tarball)
    if actual != pins.firefox_sha256:
        raise HashMismatch(
            f"{tarball.name}: expected {pins.firefox_sha256}, got {actual}"
        )
    return tarball


def fetch_ublock(pins: Pins, workdir: Path) -> Path:
    """Return the verified signed uBlock Origin XPI, downloading only if absent.

    A file that fails the hash is deleted, so a rerun fetches it again.
    """
    v = pins.ublock_version
    xpi = workdir / f"uBlock0_{v}.firefox.signed.xpi"
    if not xpi.exists():
        download(UBLOCK_URL.format(v=v), xpi)
    actual = sha256_file(xpi)
    if actual != pins.ublock_sha256:
        xpi.unlink()
        raise HashMismatch(f"{xpi.name}: expected {pins.ublock_sha256}, got {actual}")
    return xpi


def _rev(checkout: Path, name: str) -> str:
    out = subprocess.run(["git", "rev-parse", name], cwd=checkout, check=True,
                         capture_output=True, text=True)
    return out.stdout.strip()


def _fetch(ref: str, dest: Path) -> bool:
    """git fetch one ref into dest. False when Codeberg keeps failing."""
    cmd = ["git", "-c", "http.version=HTTP/1.1", "fetch", "-q", "--depth", "1",
           "origin", ref]
    for attempt in range(FETCH_TRIES):
        if attempt:
            time.sleep(RETRY_WAIT_S)
        try:
            if subprocess.run(cmd, cwd=dest, timeout=FETCH_TIMEOUT_S).returncode == 0:
                return True
        except subprocess.TimeoutExpired:
            print(f"git fetch: no answer after {FETCH_TIMEOUT_S} s", file=sys.stderr)
    return False


def _download_archive(url: str, dest: Path) -> None:
    for tries_left in reversed(range(ARCHIVE_TRIES)):
        try:
            download(url, dest)
            return
        except OSError as exc:  # URLError and timeouts are OSErrors
            if not tries_left:
                raise
            print(f"{url}: {exc}; trying again", file=sys.stderr)
            time.sleep(RETRY_WAIT_S)


def _extract_archive(tarball: Path, dest: Path) -> None:
    """Extract below the archive's one top-level directory into the empty dest."""
    with tarfile.open(tarball, "r:gz") as tar:
        members = []
        for member in tar:
            parts = PurePosixPath(member.name).parts
            if any(part.lower() == ".git" for part in parts):
                raise LibreWolfMismatch(f"the archive holds git metadata: {member.name}")
            if len(parts) < 2:
                continue  # the top-level directory
            if member.islnk():
                raise LibreWolfMismatch(f"the archive holds a hard link: {member.name}")
            members.append(member.replace(name="/".join(parts[1:]), deep=False))
        # The data filter refuses absolute paths, "..", links out of dest and devices.
        tar.extractall(dest, members=members, filter="data")


def _unpack_archive(pins: Pins, dest: Path) -> None:
    """Fill the empty repository dest from the archive, as one local commit.

    The files are unpacked outside any repository and compared with the pinned
    tree hash, which covers every name, mode and byte, before dest sees them.
    """
    git = ["git", "-c", "core.autocrlf=false", "-c", "core.fileMode=true",
           "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgSign=false",
           "-c", "user.name=kyber-fox", "-c", "user.email=kyber-fox@example.invalid"]
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        tarball, files, meta = Path(tmp) / "a.tar.gz", Path(tmp) / "files", Path(tmp) / "meta"
        _download_archive(LIBREWOLF_ARCHIVE_URL.format(commit=pins.librewolf_commit), tarball)
        files.mkdir()
        try:
            _extract_archive(tarball, files)
        except tarfile.TarError as exc:
            raise LibreWolfMismatch(f"unsafe or broken archive: {exc}") from exc
        subprocess.run(["git", "init", "-q", "--bare", str(meta)], check=True)
        outside = [*git, f"--git-dir={meta}", f"--work-tree={files}"]
        subprocess.run([*outside, "add", "-A", "-f"], cwd=files, check=True)
        actual = subprocess.run([*outside, "write-tree"], cwd=files, check=True,
                                capture_output=True, text=True).stdout.strip()
        if actual != pins.librewolf_tree:
            raise LibreWolfMismatch(
                f"LibreWolf {pins.librewolf_ref} archive: expected tree "
                f"{pins.librewolf_tree}, got {actual}"
            )
        for path in files.iterdir():
            path.rename(dest / path.name)
    subprocess.run([*git, "add", "-A", "-f"], cwd=dest, check=True)
    subprocess.run([*git, "commit", "-q", "--no-verify", "-m",
                    f"LibreWolf {pins.librewolf_ref} from its archive"], cwd=dest, check=True)


def _clone_librewolf(pins: Pins, dest: Path) -> None:
    """Fetch the pinned ref into the empty directory dest."""
    for cmd in (
        ["git", "init", "-q"],
        ["git", "remote", "add", "origin", LIBREWOLF_URL],
    ):
        subprocess.run(cmd, cwd=dest, check=True)
    if not _fetch(pins.librewolf_ref, dest):
        print("Codeberg's git server is failing; using the source archive", file=sys.stderr)
        _unpack_archive(pins, dest)
        return
    # Check the fetched commit before it is checked out, so a moved tag
    # never reaches the work tree.
    fetched = _rev(dest, "FETCH_HEAD^{commit}")
    if fetched != pins.librewolf_commit:
        raise LibreWolfMismatch(
            f"LibreWolf {pins.librewolf_ref}: expected commit "
            f"{pins.librewolf_commit}, got {fetched}"
        )
    subprocess.run(["git", "-c", "advice.detachedHead=false", "checkout", "-q",
                    "FETCH_HEAD"], cwd=dest, check=True)


def fetch_librewolf(pins: Pins, workdir: Path) -> Path:
    """Return the LibreWolf checkout with the pinned tree.

    An existing checkout with another tree is replaced. A fresh fetch that
    does not hold the pinned tree raises LibreWolfMismatch.
    """
    dest = workdir / "librewolf"
    if dest.exists():
        if _rev(dest, "HEAD^{tree}") == pins.librewolf_tree:
            return dest
        shutil.rmtree(dest)
    tmp = workdir / "librewolf.part"
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir()
    try:
        _clone_librewolf(pins, tmp)
        actual = _rev(tmp, "HEAD^{tree}")
        if actual != pins.librewolf_tree:
            raise LibreWolfMismatch(
                f"LibreWolf {pins.librewolf_ref}: expected tree "
                f"{pins.librewolf_tree}, got {actual}"
            )
    except BaseException:
        shutil.rmtree(tmp, ignore_errors=True)
        raise
    tmp.rename(dest)
    return dest
