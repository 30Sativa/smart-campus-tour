"""Structure rules of the service and its scripts, checked from the source (AGENTS.md §3)."""

import ast
import re
import sys
import unittest
from pathlib import Path

from campus_assistant.config import Settings
from campus_assistant.models import LlmAnswer
from campus_assistant.prompting import RESPONSE_SCHEMA
from campus_assistant.providers.anthropic_claude import ANSWER_JSON_SCHEMA, AnthropicProvider
from campus_assistant.providers.gemini import GEMINI_BASE_URL
from campus_assistant.providers.gemini_embed import GeminiEmbedder
from helpers import REPO_AI

PACKAGE = "campus_assistant"
SRC = REPO_AI / "src" / PACKAGE
SCRIPTS = REPO_AI / "scripts"

# Bottom to top: a module imports only from rows above its own in this list, so there is no import cycle.
# A new module has to be given a place here.
LAYERS = (
    {"", "config", "content_format", "guards", "resilience", "providers.base"},
    {"models", "providers", "providers.transport"},
    {"content", "cache"},
    {"prompting", "retrieval"},
    {"providers.gemini", "providers.openai_compat", "providers.anthropic_claude", "providers.fake"},
    {"providers.gemini_embed"},
    {"service"},
    {"evaluation"},
    {"composition", "api"},
    {"__main__"},
)
ADAPTERS = {"providers.gemini", "providers.gemini_embed", "providers.openai_compat", "providers.anthropic_claude",
            "providers.fake"}
# Who may use what; any other third-party package (a robot client, a second HTTP library, ...) is refused.
THIRD_PARTY = {
    "pydantic": {"models", "service", "api"},
    "starlette": {"api"},
    "uvicorn": {"__main__"},
    "anthropic": {"providers.anthropic_claude"},
}
NETWORK = {"urllib.request", "urllib.error", "http", "http.client", "socket", "ssl", "ftplib", "smtplib"}
# Run by scripts/verify before the service's dependencies are installed.
LIBRARY_FREE_SCRIPTS = ("check_content", "draft_common", "draft_poi_content", "draft_from_web")


def module_name(path: Path) -> str:
    parts = path.relative_to(SRC).with_suffix("").parts
    return ".".join(p for p in parts if p != "__init__")


def imports(path: Path, module: str = "", top_level_only: bool = False) -> list[tuple[str, list[str]]]:
    """(absolute module, imported names) of every import in the file."""
    tree = ast.parse(path.read_text(encoding="utf-8"))
    package = [PACKAGE, *(module.split(".") if path.name == "__init__.py" and module else module.split(".")[:-1])]
    found = []
    for node in tree.body if top_level_only else ast.walk(tree):
        if isinstance(node, ast.Import):
            found += [(a.name, []) for a in node.names]
        elif isinstance(node, ast.ImportFrom):
            base = package[: len(package) - node.level + 1] if node.level else []
            found.append((".".join([*base, *([node.module] if node.module else [])]), [a.name for a in node.names]))
    return found


SOURCES = {module_name(p): p for p in sorted(SRC.rglob("*.py"))}


def internal_imports(module: str) -> set[str]:
    used = set()
    for name, names in imports(SOURCES[module], module):
        if name == PACKAGE or name.startswith(PACKAGE + "."):
            target = name[len(PACKAGE) + 1:]
            children = {f"{target}.{n}".lstrip(".") for n in names} & SOURCES.keys()  # from . import guards
            used |= children or {target}
    return used


class LayerTest(unittest.TestCase):
    def test_modules_only_import_lower_layers(self) -> None:
        level = {m: n for n, row in enumerate(LAYERS) for m in row}
        self.assertEqual(set(SOURCES) ^ set(level), set(), "give every module one place in LAYERS")
        wrong = [f"{m} -> {t}" for m in SOURCES for t in internal_imports(m) if level[t] >= level[m]]
        self.assertEqual(wrong, [])

    def test_only_the_composition_module_knows_concrete_providers(self) -> None:
        wrong = [f"{m} -> {t}" for m in SOURCES if m not in ADAPTERS | {"composition"}
                 for t in internal_imports(m) & ADAPTERS]
        self.assertEqual(wrong, [])

    def test_only_the_entry_modules_read_the_settings(self) -> None:
        users = {m for m in SOURCES if "config" in internal_imports(m)}
        self.assertEqual(users - {"composition", "api", "__main__"}, set())

    def test_third_party_and_network_modules_stay_in_their_place(self) -> None:
        wrong = []
        for m, path in SOURCES.items():
            for name, _ in imports(path, m):
                top = name.split(".")[0]
                if name in NETWORK and m != "providers.transport":
                    wrong.append(f"{m} -> {name}")
                elif top not in {*sys.stdlib_module_names, PACKAGE} and m not in THIRD_PARTY.get(top, set()):
                    wrong.append(f"{m} -> {name}")
        self.assertEqual(wrong, [])


class ScriptTest(unittest.TestCase):
    def test_scripts_use_the_production_wiring(self) -> None:
        """Only draft_common builds a provider of its own (the draft tools need another response schema)."""
        wrong = [f"{p.name} -> {name}" for p in SCRIPTS.glob("*.py") if not p.name.startswith("test_")
                 for name, _ in imports(p)
                 if name.removeprefix(PACKAGE + ".") in ADAPTERS and p.name != "draft_common.py"]
        self.assertEqual(wrong, [])

    def test_no_private_name_crosses_a_file(self) -> None:
        files = [*SOURCES.values(), *SCRIPTS.glob("*.py")]
        wrong = [f"{p.name}: {n}" for p in files for _, names in imports(p) for n in names
                 if n.startswith("_") and not n.startswith("__")]
        self.assertEqual(wrong, [])

    def test_content_scripts_start_without_the_dependencies(self) -> None:
        allowed = {*sys.stdlib_module_names, *LIBRARY_FREE_SCRIPTS}
        free = {f"{PACKAGE}.content_format", f"{PACKAGE}.guards"}  # both in the bottom layer, no third-party import
        wrong = [f"{s} -> {name}" for s in LIBRARY_FREE_SCRIPTS
                 for name, _ in imports(SCRIPTS / f"{s}.py", top_level_only=True)
                 if name.split(".")[0] not in allowed and name not in free]
        self.assertEqual(wrong, [])


class OneSourceTest(unittest.TestCase):
    """Values that must exist twice (a default next to its setting, two schema dialects) have to agree."""

    ENV_NAME = r"(?:AI|GEMINI|OPENAI|ANTHROPIC)_[A-Z_]+"

    def documented(self, *path: str) -> set[str]:
        text = REPO_AI.joinpath(*path).read_text(encoding="utf-8")
        return set(re.findall(rf"^#?\s*({self.ENV_NAME})=", text, re.MULTILINE))

    def test_env_example_lists_exactly_the_settings(self) -> None:
        read = set(re.findall(rf'"({self.ENV_NAME})"', SOURCES["config"].read_text(encoding="utf-8")))
        self.assertEqual(self.documented(".env.example"), read)
        self.assertLessEqual(self.documented("deploy", "ai-assistant.env.example"), read)

    def test_adapter_defaults_match_the_settings(self) -> None:
        embedder = GeminiEmbedder("key")
        self.assertEqual(Settings.gemini_base_url, GEMINI_BASE_URL)
        self.assertEqual(Settings.gemini_embed_model, embedder.model)
        self.assertEqual(Settings.embed_dimensions, embedder.dimensions)
        self.assertEqual(Settings.anthropic_model, AnthropicProvider("key").model)

    def test_response_schemas_match_the_parsed_answer(self) -> None:
        fields = list(LlmAnswer.model_fields)
        for schema in (RESPONSE_SCHEMA, ANSWER_JSON_SCHEMA):
            self.assertEqual((list(schema["properties"]), schema["required"]), (fields, fields))


if __name__ == "__main__":
    unittest.main()
