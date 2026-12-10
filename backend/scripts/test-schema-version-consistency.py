#!/usr/bin/env python3
"""Fail when a copy of the supported database schema version drifts.

The schema version is repeated across the DB tool image, the deploy scripts, the
release-manifest validator and the backend workflows. A copy left behind once let
a main push publish a 1.26 manifest that the 1.25 validator then rejected, and only
the main-only release gate noticed. This check runs in PR verification instead.

ARG VERSION in backend/Dockerfile.db-init is the reference value.
"""
from __future__ import annotations

import re
import shutil
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
REFERENCE = ("backend/Dockerfile.db-init", r"^ARG VERSION=(\d+\.\d+)$")

# (file, pattern); every match's group 1 must equal the reference, and each
# pattern must match at least once so a reworded line cannot silently escape.
COPIES = (
    # The newest snapshot is the last one copied into the image.
    ("backend/Dockerfile.db-init", r"database/smart-campus-tour-schema-v(\d+\.\d+)\.sql \\\n(?!\s*database/smart-campus-tour-schema-v)"),
    ("backend/deploy/validate-release-manifest.py", r'database_schema_version"\) != "(\d+\.\d+)"'),
    ("backend/deploy/validate-release-manifest.py", r"must be the supported value (\d+\.\d+)\."),
    ("backend/deploy/deploy-ec2.sh", r"DB_SCHEMA_VERSION:-\} == (\d+\.\d+) "),
    ("backend/deploy/upgrade-db-schema-ec2.sh", r'"\$schema_version" == (\d+\.\d+) '),
    ("backend/deploy/upgrade-db-schema-ec2.sh", r"upgrade-db\.sh --upgrade-to-v(\d+\.\d+)"),
    ("backend/deploy/upgrade-db.sh", r"--upgrade-to-v(\d+\.\d+)"),
    ("backend/deploy/init-db.sh", r"@name=N'CampusTourSchemaVersion', @value=N'(\d+\.\d+)'"),
    ("backend/deploy/init-db.sh", r":r /database/smart-campus-tour-schema-v(\d+\.\d+)\.sql"),
    (".github/workflows/backend-verify.yml", r'^  DATABASE_SCHEMA_VERSION: "(\d+\.\d+)"$'),
    (".github/workflows/backend-db-schema-upgrade.yml", r"verified v(\d+\.\d+) database tool"),
    # The deployment smoke test reads the snapshot hash from ARG VERSION, but its structure check lists the newest
    # schema objects by hand: a bump must revisit that list (v1.30/v1.31 once left it on v1.29 and broke main).
    ("backend/scripts/test-deployment", r"THROW 51001, 'Expected v(\d+\.\d+) "),
)

# Literal versions must not creep back into the workflow next to the variable.
NO_LITERALS = (".github/workflows/backend-verify.yml", r"schema-v\d+\.\d+|VERSION=\d+\.\d+|== \d+\.\d+ |schema_version=\d+\.\d+")


def check(root: Path) -> list[str]:
    def read(rel: str) -> str:
        return (root / rel).read_text(encoding="utf-8").replace("\r\n", "\n")

    errors: list[str] = []
    ref_file, ref_pattern = REFERENCE
    found = re.findall(ref_pattern, read(ref_file), re.MULTILINE)
    if len(found) != 1:
        return [f"{ref_file}: expected exactly one 'ARG VERSION=<major.minor>', found {len(found)}"]
    expected = found[0]

    if not (root / f"backend/database/smart-campus-tour-schema-v{expected}.sql").is_file():
        errors.append(f"backend/database/smart-campus-tour-schema-v{expected}.sql is missing")

    for rel, pattern in COPIES:
        matches = re.findall(pattern, read(rel), re.MULTILINE)
        if not matches:
            errors.append(f"{rel}: no schema version found for pattern {pattern!r}; update this check with the file")
        for value in matches:
            if value != expected:
                errors.append(f"{rel}: schema version {value} differs from {ref_file} ({expected})")

    rel, pattern = NO_LITERALS
    for line_no, line in enumerate(read(rel).splitlines(), 1):
        if not line.lstrip().startswith("#") and re.search(pattern, line):
            errors.append(f"{rel}:{line_no}: literal schema version; use DATABASE_SCHEMA_VERSION")
    return errors


def self_test() -> None:
    """A drifted copy and a reintroduced literal must both be reported."""
    files = {rel for rel, _ in COPIES} | {REFERENCE[0], NO_LITERALS[0]}
    with tempfile.TemporaryDirectory(prefix="campustour-schema-version-") as temp:
        root = Path(temp)
        for rel in files:
            (root / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(REPO / rel, root / rel)
        expected = re.findall(REFERENCE[1], (root / REFERENCE[0]).read_text(encoding="utf-8"), re.MULTILINE)[0]
        schema = root / f"backend/database/smart-campus-tour-schema-v{expected}.sql"
        schema.parent.mkdir(parents=True, exist_ok=True)
        schema.write_text("-- fixture\n", encoding="utf-8")
        assert check(root) == [], check(root)

        validator = root / "backend/deploy/validate-release-manifest.py"
        validator.write_text(validator.read_text(encoding="utf-8").replace(f'!= "{expected}"', '!= "0.1"'), encoding="utf-8")
        workflow = root / ".github/workflows/backend-verify.yml"
        workflow.write_text(workflow.read_text(encoding="utf-8") + f"\n      - run: docker pull x/backend-db-init:schema-v{expected}\n", encoding="utf-8")
        errors = check(root)
        assert any("validate-release-manifest.py: schema version 0.1" in e for e in errors), errors
        assert any("literal schema version" in e for e in errors), errors


def main() -> int:
    self_test()
    errors = check(REPO)
    for error in errors:
        print(f"FAIL: {error}", file=sys.stderr)
    if errors:
        return 1
    print("PASS: every copy of the database schema version matches backend/Dockerfile.db-init.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
