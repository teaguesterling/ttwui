import pathlib
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from tests.stub_device import StubDevice  # noqa: E402


@pytest.fixture
def stub():
    s = StubDevice()
    s.addr = s.start()
    try:
        yield s
    finally:
        s.stop()
