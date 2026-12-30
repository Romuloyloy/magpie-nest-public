"""Run python research/002/measure.py from the repository root with BASE available."""
import hashlib
import io
import json
import platform
import statistics
import subprocess
import time

BASE = "3607cdb1d91405b78166d2095814838ec599957c"
FILES = ["AGENTS.md", "docs/WORKFLOW.md", "scripts/check_project.py",
         "scripts/verify.py", "scripts/test_verify.py", ".github/workflows/ci.yml"]
ROUNDS = 10


def individual(refs):
    return [subprocess.check_output(["git", "cat-file", "blob", ref],
                                    stderr=subprocess.PIPE) for ref in refs]


def parse(raw, count):
    stream = io.BytesIO(raw)
    blobs = []
    for _ in range(count):
        fields = stream.readline().split()
        if len(fields) != 3 or fields[1] != b"blob":
            raise ValueError("Missing or invalid blob header")
        size = int(fields[2])
        data = stream.read(size)
        if len(data) != size or stream.read(1) != b"\n":
            raise ValueError("Incomplete blob")
        blobs.append(data)
    if stream.read():
        raise ValueError("Trailing data")
    return blobs


def batch(refs):
    raw = subprocess.check_output(["git", "cat-file", "--batch"],
                                  input=("\n".join(refs) + "\n").encode())
    return parse(raw, len(refs))


def negatives():
    missing = [BASE + ":research/002/nonexistent"]
    for read, args, error in [(individual, (missing,), subprocess.CalledProcessError),
                              (batch, (missing,), ValueError),
                              (parse, (b"abc blob 4\nx\n", 1), ValueError)]:
        try:
            read(*args)
        except error:
            continue
        raise RuntimeError("Accepted missing or truncated input")


def measure(files):
    refs = [BASE + ":" + path for path in files]
    expected = individual(refs)
    if batch(refs) != expected:
        raise RuntimeError("Warmup mismatch")
    digests = [hashlib.sha256(data).hexdigest() for data in expected]
    methods = [individual, batch]
    samples = {read.__name__: [] for read in methods}
    for i in range(ROUNDS):
        for read in methods if i % 2 == 0 else methods[::-1]:
            start = time.perf_counter_ns()
            data = read(refs)
            elapsed = time.perf_counter_ns() - start
            if data != expected or [hashlib.sha256(b).hexdigest() for b in data] != digests:
                raise RuntimeError("Payload mismatch")
            samples[read.__name__].append(elapsed / 1e6)
    return {
        "files_sha256": dict(zip(files, digests)),
        "payload_bytes": sum(map(len, expected)),
        "git_invocations_per_sample": {"individual": len(files), "batch": 1},
        "wall_ms": samples,
        "median_ms": {k: statistics.median(v) for k, v in samples.items()},
    }


if __name__ == "__main__":
    negatives()
    print(json.dumps({
        "base": BASE, "os": platform.system(), "python": platform.python_version(),
        "git": subprocess.check_output(["git", "--version"], text=True).strip(),
        "checks": "Both reject missing file; parser rejects truncated blob",
        "order": "One warmup pair, then alternating pairs starting individual first",
        "control": measure(FILES[:1]), "bundle": measure(FILES),
    }, indent=2))
