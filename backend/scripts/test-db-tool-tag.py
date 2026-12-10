#!/usr/bin/env python3
"""Exercise check-db-tool-tag.sh against a fake docker and a fixture git history.

Backend Verify reuses ghcr.io/.../backend-db-init:schema-v<N> only when no DB tool input
changed since the commit in the tag's org.opencontainers.image.revision label. If the main
run that changed a DB tool input failed a gate, the tag still holds the older DB tool; a
later commit whose own diff does not touch DB tool inputs must rebuild, not reuse it.
"""
from __future__ import annotations

import json
import os
import shutil
import stat
import subprocess
import tempfile
from pathlib import Path


SCRIPTS = Path(__file__).resolve().parent
REPO = SCRIPTS.parents[1]
WORKFLOW = REPO / ".github" / "workflows" / "backend-verify.yml"
IMAGE = "ghcr.io/30sativa/smart-campus-tour/backend-db-init:schema-v9.99"
REVISION_LABEL = "org.opencontainers.image.revision"

FAKE_DOCKER = r"""#!/usr/bin/env bash
printf '%s\n' "$*" >> "$FAKE_DOCKER_LOG"
[[ "$*" == "buildx imagetools inspect $EXPECTED_IMAGE --format {{json .Image}}" ]] || { echo "unexpected docker call: $*" >&2; exit 99; }
[[ $FAKE_DOCKER_MODE == fail ]] && { echo 'manifest unknown' >&2; exit 1; }
cat "$FAKE_IMAGE_JSON"
"""


def image(labels: dict[str, str] | None) -> dict:
    config = {"Env": ["PATH=/usr/bin"]}
    if labels is not None:
        config["Labels"] = labels
    return {"architecture": "amd64", "os": "linux", "config": config}


def run() -> None:
    with tempfile.TemporaryDirectory(prefix="campustour-db-tool-tag-") as temp:
        root = Path(temp) / "repo"
        bin_dir = Path(temp) / "bin"
        (root / "backend/scripts").mkdir(parents=True)
        bin_dir.mkdir()
        for name in ("check-db-tool-tag.sh", "detect-ci-changes.sh"):
            shutil.copyfile(SCRIPTS / name, root / "backend/scripts" / name)
        docker = bin_dir / "docker"
        docker.write_text(FAKE_DOCKER, encoding="utf-8", newline="\n")
        docker.chmod(docker.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
        image_json = Path(temp) / "image.json"
        docker_log = Path(temp) / "docker.log"

        def git(*args: str) -> str:
            return subprocess.run(
                ["git", "-C", str(root), *args], check=True, text=True, capture_output=True,
            ).stdout.strip()

        def commit(path: str, content: str) -> str:
            target = root / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(content, encoding="utf-8")
            git("add", path)
            git("commit", "--quiet", "-m", "change " + path)
            return git("rev-parse", "HEAD")

        git("init", "--quiet")
        git("config", "user.name", "DB tool tag fixture")
        git("config", "user.email", "db-tool-tag@example.invalid")
        git("add", ".")
        git("commit", "--quiet", "-m", "scripts")
        commit("backend/src/api.cs", "baseline")
        promoted = commit("backend/database/smart-campus-tour-runtime-permissions.sql", "GRANT SELECT")
        api_only = commit("backend/src/api.cs", "API change after the promoted tag")
        # The main run for this commit failed a gate, so the tag was never promoted again.
        db_changed = commit("backend/database/smart-campus-tour-runtime-permissions.sql", "GRANT SELECT, DELETE")
        later_api_only = commit("backend/src/api.cs", "API change after the unpromoted DB change")
        later_docs_only = commit("backend/database/README.md", "docs only")

        def check(head: str, payload: object = None, mode: str = "ok",
                  github_output: Path | None = None) -> subprocess.CompletedProcess[str]:
            image_json.write_text(json.dumps(payload) if not isinstance(payload, str) else payload, encoding="utf-8")
            docker_log.write_text("")
            env = os.environ.copy()
            env.pop("GITHUB_OUTPUT", None)
            if github_output is not None:
                env["GITHUB_OUTPUT"] = str(github_output)
            env.update({
                "PATH": f"{bin_dir}{os.pathsep}{env['PATH']}",
                "FAKE_DOCKER_MODE": mode,
                "FAKE_IMAGE_JSON": str(image_json),
                "FAKE_DOCKER_LOG": str(docker_log),
                "EXPECTED_IMAGE": IMAGE,
            })
            return subprocess.run(
                ["bash", "backend/scripts/check-db-tool-tag.sh", IMAGE, head],
                cwd=root, text=True, capture_output=True, check=False, env=env,
            )

        def expect(name: str, head: str, payload: object, rebuild: bool, reason: str = "",
                   mode: str = "ok") -> None:
            result = check(head, payload, mode)
            if result.returncode != 0:
                raise AssertionError(f"{name}: exited {result.returncode}: {result.stderr}")
            outputs = [line for line in result.stdout.splitlines() if line.startswith("rebuild=")]
            expected = f"rebuild={'true' if rebuild else 'false'}"
            if outputs != [expected]:
                raise AssertionError(f"{name}: expected [{expected!r}], got {outputs!r} ({result.stdout!r})")
            if reason and reason not in result.stdout:
                raise AssertionError(f"{name}: expected {reason!r} in {result.stdout!r}")
            if rebuild and "::notice::" not in result.stdout:
                raise AssertionError(f"{name}: a rebuild must be announced with ::notice::")
            if docker_log.read_text().count("\n") != 1:
                raise AssertionError(f"{name}: expected exactly one docker call, got {docker_log.read_text()!r}")

        labelled = lambda rev: image({REVISION_LABEL: rev, "org.smartcampus.database.schema-version": "9.99"})

        expect("current tag, API-only head", api_only, labelled(promoted), False)
        expect("stale tag after an unpromoted DB change", later_api_only, labelled(promoted), True,
               f"is stale: DB tool inputs changed between its revision {promoted} and {later_api_only}")
        expect("stale tag, docs-only head", later_docs_only, labelled(promoted), True, "is stale")
        expect("tag rebuilt from the DB change", later_api_only, labelled(db_changed), False)
        expect("tag at head", db_changed, labelled(db_changed), False)
        expect("platform map shape, current", api_only, {"linux/amd64": labelled(promoted)}, False)
        expect("platform map shape, stale", later_api_only, {"linux/amd64": labelled(promoted)}, True, "is stale")
        expect("tag not published", later_api_only, labelled(db_changed), True, "is not published", mode="fail")
        expect("no labels", api_only, image(None), True, "has no usable")
        expect("no revision label", api_only, image({"org.smartcampus.database.schema-version": "9.99"}), True, "has no usable")
        expect("short revision label", api_only, labelled(promoted[:12]), True, "has no usable")
        expect("unparseable inspect output", api_only, "not json", True, "has no usable")
        unknown = "0123456789abcdef0123456789abcdef01234567"
        expect("revision outside the checkout", api_only, labelled(unknown), True, "which is not in this checkout")

        output = Path(temp) / "github-output"
        output.write_text("")
        result = check(later_api_only, labelled(promoted), github_output=output)
        if result.returncode != 0 or output.read_text() != "rebuild=true\n" or "rebuild=" in result.stdout:
            raise AssertionError(f"GITHUB_OUTPUT: expected only rebuild=true there, got {output.read_text()!r} / {result.stdout!r}")

        # A head that cannot be compared must fail the job instead of silently reusing the tag.
        output.write_text("")
        result = check(unknown, labelled(promoted), github_output=output)
        if result.returncode == 0 or f"commit {unknown} is not available" not in result.stderr or output.read_text():
            raise AssertionError(f"missing head: expected failure without outputs, got {result.returncode} {result.stderr!r}")
        result = check("HEAD", labelled(promoted))
        if result.returncode != 2:
            raise AssertionError(f"abbreviated head: expected usage error, got {result.returncode}")

    workflow = WORKFLOW.read_text(encoding="utf-8")
    for needle in (
        "database_tool_changed: ${{ steps.dbtag.outputs.rebuild == 'true' && 'true' || steps.detect.outputs.database_tool_changed }}",
        'bash backend/scripts/check-db-tool-tag.sh \\\n            "ghcr.io/30sativa/smart-campus-tour/backend-db-init:schema-v${DATABASE_SCHEMA_VERSION}" "$HEAD_SHA"',
    ):
        if needle not in workflow:
            raise AssertionError(f"backend-verify.yml no longer wires the DB tool tag check: missing {needle!r}")
    if "docker manifest inspect" in workflow:
        raise AssertionError("backend-verify.yml must not decide DB tool reuse from tag existence alone")

    print("PASS: the versioned DB tool tag is reused only when its revision label is readable and no DB tool"
          " input changed since; missing, unlabelled, unknown-revision and stale tags rebuild, and an"
          " uncomparable head fails.")


if __name__ == "__main__":
    run()
