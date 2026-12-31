import dataclasses
import io
import shutil
import subprocess
import tarfile

import pytest

from tests.conftest import git_init, pins_newer_firefox, tree_of
from tools import sources
from tools.sources import LibreWolfMismatch, fetch_librewolf


def _head(path):
    return subprocess.run(["git", "rev-parse", "HEAD"], cwd=path, check=True,
                          capture_output=True, text=True).stdout.strip()


def test_stale_librewolf_checkout_is_refetched(tmp_path, fake_sources, monkeypatch):
    # Replace the seeded checkout with an older one at the same path.
    shutil.rmtree(fake_sources)
    git_init(fake_sources, {"old.txt": "old\n"})
    fresh = git_init(tmp_path / "probe", {"new.txt": "new\n"})
    pins = dataclasses.replace(pins_newer_firefox(), librewolf_commit=fresh,
                               librewolf_tree=tree_of(tmp_path / "probe"))
    assert _head(fake_sources) != fresh
    calls = []

    def fake_clone(pins_, dest):
        calls.append(dest)
        git_init(dest, {"new.txt": "new\n"})

    monkeypatch.setattr(sources, "_clone_librewolf", fake_clone)
    path = fetch_librewolf(pins, tmp_path)
    assert len(calls) == 1
    assert (path / "new.txt").exists() and not (path / "old.txt").exists()
    assert _head(path) == fresh


def test_matching_librewolf_checkout_is_not_refetched(tmp_path, fake_sources, monkeypatch):
    monkeypatch.setattr(sources, "_clone_librewolf",
                        lambda *a: pytest.fail("must not fetch"))
    assert fetch_librewolf(pins_newer_firefox(), tmp_path) == fake_sources


def test_fetched_librewolf_commit_mismatch_raises(tmp_path, monkeypatch):
    def fake_clone(pins_, dest):
        git_init(dest, {"x.txt": "x\n"})

    monkeypatch.setattr(sources, "_clone_librewolf", fake_clone)
    with pytest.raises(LibreWolfMismatch, match="expected"):
        fetch_librewolf(pins_newer_firefox(), tmp_path)
    assert not (tmp_path / "librewolf").exists()


def _archive(tmp_path, files):
    """A tarball with one top-level directory, as Codeberg makes it, and its tree."""
    src = tmp_path / "src" / "source"
    git_init(src, files)
    tree = tree_of(src)
    tarball = tmp_path / "archive.tar.gz"
    subprocess.run(["tar", "-czf", str(tarball), "--exclude=.git", "-C", str(src.parent),
                    "source"], check=True)
    return tarball, tree


def _broken_git_server(monkeypatch, tarball, failed_downloads=0):
    left = [failed_downloads]

    def fake_download(url, dest):
        assert url.endswith(f"/{pins_newer_firefox().librewolf_commit}.tar.gz")
        if left[0]:
            left[0] -= 1
            raise OSError("HTTP Error 504")
        shutil.copy(tarball, dest)

    monkeypatch.setattr(sources, "_fetch", lambda ref, dest: False)
    monkeypatch.setattr(sources, "download", fake_download)
    monkeypatch.setattr(sources.time, "sleep", lambda s: None)


def test_archive_stands_in_for_a_failing_git_server(tmp_path, monkeypatch):
    tarball, tree = _archive(tmp_path, {"assets/patches.txt": "a\n", ".hidden": "b\n"})
    _broken_git_server(monkeypatch, tarball, failed_downloads=2)
    pins = dataclasses.replace(pins_newer_firefox(), librewolf_tree=tree)
    path = fetch_librewolf(pins, tmp_path)
    assert (path / "assets/patches.txt").read_text() == "a\n"
    # The next run finds the pinned tree and fetches nothing.
    monkeypatch.setattr(sources, "_clone_librewolf", lambda *a: pytest.fail("must not fetch"))
    assert fetch_librewolf(pins, tmp_path) == path


def test_changed_archive_is_refused(tmp_path, monkeypatch):
    _, tree = _archive(tmp_path / "good", {"x.patch": "good\n"})
    tarball, _ = _archive(tmp_path / "bad", {"x.patch": "evil\n"})
    _broken_git_server(monkeypatch, tarball)
    pins = dataclasses.replace(pins_newer_firefox(), librewolf_tree=tree)
    with pytest.raises(LibreWolfMismatch, match="expected tree"):
        fetch_librewolf(pins, tmp_path)
    assert not (tmp_path / "librewolf").exists()


@pytest.mark.parametrize("name", ["source/.git/config", "source/.GIT/hooks/pre-commit",
                                  "source/sub/.git", "source/../../evil", "/source/evil"])
def test_archive_cannot_reach_git_or_leave_its_directory(tmp_path, monkeypatch, name):
    tarball = tmp_path / "archive.tar.gz"
    with tarfile.open(tarball, "w:gz") as tar:
        info = tarfile.TarInfo(name)
        info.size = 4
        tar.addfile(info, io.BytesIO(b"evil"))
    _broken_git_server(monkeypatch, tarball)
    work = tmp_path / "work"
    work.mkdir()
    with pytest.raises(LibreWolfMismatch):
        fetch_librewolf(pins_newer_firefox(), work)
    assert list(work.iterdir()) == []
    assert not (tmp_path / "evil").exists()


def test_git_fetch_is_retried_then_given_up(tmp_path, monkeypatch):
    calls = []

    def fake_run(cmd, cwd, timeout):
        calls.append(cmd)
        if len(calls) == 1:
            raise subprocess.TimeoutExpired(cmd, timeout)
        return subprocess.CompletedProcess(cmd, 0 if len(calls) == ok_at else 128)

    monkeypatch.setattr(sources.subprocess, "run", fake_run)
    monkeypatch.setattr(sources.time, "sleep", lambda s: None)
    ok_at = 2
    assert sources._fetch("1.0-1", tmp_path) is True
    calls.clear()
    ok_at = 0
    assert sources._fetch("1.0-1", tmp_path) is False
    assert len(calls) == sources.FETCH_TRIES
