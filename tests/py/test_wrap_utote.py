import pathlib
import subprocess

import pytest

from tools import wrap_utote

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC = ROOT / "web" / "state" / "src"
CLASSIC = ROOT / "web" / "state" / "utote.classic.js"


def _tree(tmp_path, files):
    for name, text in files.items():
        (tmp_path / name).write_text(text, encoding="utf-8")
    return str(tmp_path)


def test_committed_classic_file_is_the_wrapper_output():
    assert CLASSIC.read_text(encoding="utf-8") == wrap_utote.wrap(str(SRC))


def test_wrapper_adds_no_import_or_export():
    for n, line in enumerate(CLASSIC.read_text(encoding="utf-8").splitlines(), 1):
        assert not line.startswith(("import ", "export ")), (n, line)


def test_each_copied_file_runs_in_its_own_function_scope(tmp_path):
    # both files declare `helper`; one shared scope would be a redeclaration error
    d = _tree(tmp_path, {
        "adapter.js": "const helper = () => 1;\nexport const one = () => helper();\n",
        "ring.js": "", "pairing.js": "", "household.js": "",
        "unlock.js": "import { one } from './adapter.js';\nconst helper = () => 2;\nexport const two = () => helper() + one();\n",
        "local-provider.js": "export const three = 3;\n",
    })
    out = wrap_utote.wrap(d)
    code = ("globalThis.ttwui={};require('vm').runInThisContext(require('fs').readFileSync(0,'utf8'));"
            "console.log(globalThis.ttwui.state.utote.two(), globalThis.ttwui.state.utote.one())")
    res = subprocess.run(["node", "-e", code], input=out, capture_output=True, text=True, check=True)
    assert res.stdout.split() == ["3", "1"]


def test_import_with_an_alias_reads_the_shared_object(tmp_path):
    d = _tree(tmp_path, {
        "adapter.js": "export const a = 5;\n",
        "ring.js": "", "pairing.js": "", "household.js": "",
        "unlock.js": "import { a as b } from './adapter.js';\nexport const c = b + 1;\n",
        "local-provider.js": "",
    })
    out = wrap_utote.wrap(d)
    assert "import" not in [w for w in out.split() if w == "import"]
    code = ("globalThis.ttwui={};require('vm').runInThisContext(require('fs').readFileSync(0,'utf8'));"
            "console.log(globalThis.ttwui.state.utote.c)")
    res = subprocess.run(["node", "-e", code], input=out, capture_output=True, text=True, check=True)
    assert res.stdout.strip() == "6"


def test_wrapper_drops_an_export_list_with_a_trailing_comment(tmp_path):
    d = _tree(tmp_path, {
        "adapter.js": "const a = 1, b = 2;\nexport { a, b };   // note\n",
        "ring.js": "", "pairing.js": "", "household.js": "", "unlock.js": "", "local-provider.js": "",
    })
    out = wrap_utote.wrap(d)
    assert "export" not in out.replace("exports", "")
    assert "// note" not in out
    code = ("globalThis.ttwui={};require('vm').runInThisContext(require('fs').readFileSync(0,'utf8'));"
            "const u=globalThis.ttwui.state.utote;console.log(u.a,u.b)")
    res = subprocess.run(["node", "-e", code], input=out, capture_output=True, text=True, check=True)
    assert res.stdout.split() == ["1", "2"]


@pytest.mark.parametrize("line", [
    "export default 1;",
    "export * from './x.js';",
    "export { a } from './x.js';",
    "export let a = 1;",
    "const m = import('./x.js');",
    "const u = import.meta.url;",
    "await 1;",
    "import './side.js';",
])
def test_wrapper_refuses_what_a_classic_script_cannot_hold(tmp_path, line):
    d = _tree(tmp_path, {
        "adapter.js": line + "\n",
        "ring.js": "", "pairing.js": "", "household.js": "", "unlock.js": "", "local-provider.js": "",
    })
    with pytest.raises(wrap_utote.WrapError) as e:
        wrap_utote.wrap(d)
    assert "adapter.js:1" in str(e.value)


def test_wrapper_refuses_an_import_of_a_file_it_does_not_hold(tmp_path):
    d = _tree(tmp_path, {
        "adapter.js": "import { z } from './other.js';\n",
        "ring.js": "", "pairing.js": "", "household.js": "", "unlock.js": "", "local-provider.js": "",
    })
    with pytest.raises(wrap_utote.WrapError):
        wrap_utote.wrap(d)


def test_wrapper_refuses_two_files_that_export_one_name(tmp_path):
    d = _tree(tmp_path, {
        "adapter.js": "export const same = 1;\n",
        "ring.js": "", "pairing.js": "", "household.js": "",
        "unlock.js": "export const same = 2;\n",
        "local-provider.js": "",
    })
    with pytest.raises(wrap_utote.WrapError) as e:
        wrap_utote.wrap(d)
    assert "same" in str(e.value)


def test_wrapped_file_loads_as_a_classic_script():
    code = (
        "const {webcrypto}=require('crypto');globalThis.crypto=webcrypto;globalThis.ttwui={};"
        "require('vm').runInThisContext(require('fs').readFileSync(process.argv[1],'utf8'));"
        "const u=globalThis.ttwui.state.utote;"
        "console.log(['Store','setUp','unlock','LocalProvider','memoryBackend','indexedDbBackend'].map(n=>typeof u[n]).join(','))"
    )
    res = subprocess.run(["node", "-e", code, str(CLASSIC)], capture_output=True, text=True, check=True)
    assert res.stdout.strip() == "function,function,function,function,function,function"
