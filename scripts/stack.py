"""Compose launcher. Bind only the IPv4 loopback interface."""

import os
import subprocess
import sys
from ipaddress import IPv4Address
from pathlib import Path

root = Path(__file__).resolve().parents[1]
if len(sys.argv) < 3 or sys.argv[1] not in ("cpu", "gpu"):
    sys.exit("Usage: python scripts/stack.py cpu|gpu COMPOSE_ARGS")
args = ["docker", "compose", "-f", "compose.yaml"]
if sys.argv[1] == "gpu":
    args += ["-f", "compose.gpu.yaml"]
os.environ["LOOPBACK"] = str(IPv4Address(127 << 24 | 1))
if sys.argv[2] == "up":
    subprocess.run(["docker", "volume", "create", "yellow-magpie-weights"], check=True)
sys.exit(subprocess.call(args + sys.argv[2:], cwd=root))
