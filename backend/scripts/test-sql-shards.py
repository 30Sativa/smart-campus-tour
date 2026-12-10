#!/usr/bin/env python3
"""Checks backend/tests/sql-shards.json and the filters backend/scripts/sql-shards builds from it."""
import contextlib
import importlib.machinery
import importlib.util
import io
import re
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
BACKEND = HERE.parent
loader = importlib.machinery.SourceFileLoader("sql_shards", str(HERE / "sql-shards"))
spec = importlib.util.spec_from_loader("sql_shards", loader)
shards = importlib.util.module_from_spec(spec)
loader.exec_module(shards)


def main():
    config = shards.load()
    names = list(config["shards"])
    assert config["defaultShard"] in names, "defaultShard must be one of the shards"

    # A class in two shards would run twice.
    seen = {}
    for name, classes in config["shards"].items():
        for key in classes:
            assert key not in seen, f"{key} is in {seen[key]} and {name}"
            seen[key] = name

    # The workflow matrix runs exactly these shards.
    workflow = (BACKEND.parent / ".github/workflows/backend-verify.yml").read_text(encoding="utf-8")
    matrix = re.search(r"^\s+shard: \[([^\]]+)\]", workflow, re.MULTILINE)
    assert matrix, "verify-sql matrix not found"
    assert [s.strip() for s in matrix.group(1).split(",")] == names, "matrix shards differ from sql-shards.json"

    # Every listed class still exists, so a rename cannot silently move it to the default shard.
    sources = "\n".join(p.read_text(encoding="utf-8") for p in (BACKEND / "tests/SmartCampus.IntegrationTests").glob("*.cs"))
    for key in seen:
        for part in key.split("+"):
            assert re.search(rf"\bclass {re.escape(part)}\b", sources), f"{key}: no test class {part}"

    # Own classes select with a trailing dot; only the default shard adds the complement of every listed class.
    for name in names:
        expression = shards.shard_filter(config, name)
        for key in config["shards"][name]:
            assert f"FullyQualifiedName~SmartCampus.IntegrationTests.{key}." in expression
        assert ("!~" in expression) == (name == config["defaultShard"]), name
    complement = shards.shard_filter(config, config["defaultShard"]).rsplit("|", 1)[1]
    assert complement.count("!~") == len(seen)

    # The report warns when the shards' test wall differs by more than 60 s.
    def trx(start, finish, classes):
        tests = "".join(f'<UnitTest id="{i}"><TestMethod className="SmartCampus.IntegrationTests.{c}" name="M{i}"/></UnitTest>'
                        for i, c in enumerate(classes))
        results = "".join(f'<UnitTestResult testId="{i}" duration="00:00:01.5000000" outcome="Passed"/>' for i, _ in enumerate(classes))
        return (f'<TestRun xmlns="http://microsoft.com/schemas/VisualStudio/TeamTest/2010">'
                f'<Times start="2026-12-09T12:00:{start}.1234567+00:00" finish="2026-12-09T12:0{finish}.7654321+00:00"/>'
                f'<TestDefinitions>{tests}</TestDefinitions><Results>{results}</Results></TestRun>')

    with tempfile.TemporaryDirectory() as temp:
        known = next(iter(seen))
        a, b = Path(temp, "a.trx"), Path(temp, "b.trx")
        a.write_text(trx("00", "3:00", [known]))
        b.write_text(trx("00", "4:30", ["BrandNewSqlTests"]))
        wall, per_class = shards.read_trx(a)
        assert int(wall) == 180 and per_class == {known: 1.5}, (wall, per_class)
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            shards.report(config, [str(a), str(b)])
        text = out.getvalue()
        assert "::warning::verify-sql shards differ by 90 s" in text, text
        assert "BrandNewSqlTests" in text, text

    print(f"PASS: {len(seen)} SQL test classes in {len(names)} shards, each once; filters and balance warning behave.")


if __name__ == "__main__":
    main()
