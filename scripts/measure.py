"""One monitored NVIDIA trial with the project Compose services already running."""

import ctypes
import json
import os
from pathlib import Path
import subprocess
import sys
import time

stack = [sys.executable, "scripts/stack.py", "gpu"]


def sample():
    fields = "memory.used,temperature.gpu,utilization.gpu,clocks_event_reasons.hw_thermal_slowdown,clocks_event_reasons.sw_thermal_slowdown"
    line = subprocess.check_output(
        ["nvidia-smi", "--query-gpu=" + fields, "--format=csv,noheader,nounits"],
        text=True,
        timeout=4,
    ).strip()
    if "\n" in line:
        raise SystemExit("Single GPU monitor only")
    values = line.split(", ")
    if len(values) != 5 or not all(v == "Not Active" for v in values[3:]):
        raise RuntimeError("Thermal warning or unavailable counters")
    used, temp, util = map(int, values[:3])
    if temp >= 84:
        raise RuntimeError("Temperature guard")
    ram = None
    if os.name == "nt":

        class Memory(ctypes.Structure):
            _fields_ = [("size", ctypes.c_uint32), ("load", ctypes.c_uint32)] + [
                (k, ctypes.c_uint64)
                for k in (
                    "total",
                    "free",
                    "page",
                    "avail",
                    "virtual",
                    "remaining",
                    "extra",
                )
            ]

        state = Memory()
        state.size = ctypes.sizeof(state)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(state)):
            ram = (state.total - state.free) // (1024**2)
    return dict(vram_mib=used, temp_c=temp, utilization=util, system_ram_mib=ram)


def main():
    idle = sample()
    print("Initial", idle, flush=True)
    if idle["vram_mib"] > 900 or idle["utilization"] > 40 or idle["temp_c"] > 70:
        raise SystemExit("Allow the GPU to cool or finish other work")
    out = Path("artifacts")
    out.mkdir(exist_ok=True)
    target = out / f"trial-{time.time_ns()}.json"
    start = time.monotonic()
    with target.open("xb") as stream:
        job = subprocess.Popen(
            stack
            + ["exec", "-T", "app", "python", "-m", "benchmarks.run", *sys.argv[1:]],
            stdout=stream,
        )
        samples = [idle]
        try:
            while job.poll() is None:
                time.sleep(0.6)
                samples.append(sample())
                if time.monotonic() - start > 150:
                    raise RuntimeError("Trial time budget reached")
        except BaseException:
            subprocess.run(stack + ["stop", "-t", "1", "ollama"], timeout=20)
            raise
    if job.returncode:
        raise SystemExit(job.returncode)
    result = json.loads(target.read_text(encoding="utf-8"))
    peaks = {k: max(s[k] for s in samples) for k in idle if idle[k] is not None}
    result["monitor"] = {"initial": idle, "peaks": peaks, "samples": len(samples)}
    target.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(target, peaks, result["summary"])


if __name__ == "__main__":
    main()
