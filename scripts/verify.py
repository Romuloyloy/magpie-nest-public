"""Advisory local checks. Full CI still required."""

import argparse
import json
from pathlib import Path
import shutil
import subprocess as sp
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
PY = sys.executable
CHECKS = {
    "privacy": (".", [PY, "scripts/check_project.py"]),
    "unit": (
        ".",
        [PY, "-m", "unittest", "discover", "-s", "scripts", "-p", "test_verify.py"],
    ),
    "lint": (
        ".",
        [PY, "-m", "ruff", "check", "backend", "tests", "scripts", "benchmarks"],
    ),
    "backend": (".", [PY, "-m", "pytest", "-q", "--ignore=tests/test_api.py"]),
    **{
        n: ("frontend", ["npm", *args])
        for n, args in {
            "ui-lint": ["run", "lint"],
            "ui-test": ["test"],
            "ui-build": ["run", "build"],
        }.items()
    },
    **{n: (".", [PY, "scripts/stack.py", n, "config", "-q"]) for n in ("cpu", "gpu")},
}


def paths(base):
    def git(*args):
        return sp.check_output(["git", *args], cwd=ROOT, stderr=sp.PIPE)

    sha = (
        git("rev-parse", "--verify", "--end-of-options", base + "^{commit}")
        .decode()
        .strip()
    )

    def names(*args):
        return set(git(*args).decode("utf8", "surrogateescape").split("\0")) - {""}

    diff = ("diff", "--name-only", "-z", "--no-renames")
    dirty = names(*diff, "--") | names(
        "ls-files", "--others", "--exclude-standard", "-z"
    )
    return dirty | names(*diff, "--cached", sha, "--") | names(
        *diff, "--cached", "HEAD", "--"
    ), dirty


def plan(files):
    groups = set()
    for p in files:
        if (
            p.startswith("docs/")
            and p.endswith(".md")
            or p in ("README.md", "AGENTS.md", "NOTICE.md")
        ):
            continue
        if p.startswith("frontend/"):
            groups.add("ui")
        elif p.startswith(("backend/", "fixtures/", "tests/", "benchmarks/")):
            groups.add("py")
        elif p in ("compose.yaml", "compose.gpu.yaml", "scripts/stack.py"):
            groups.add("stack")
        else:
            return list(CHECKS)
    if len(groups) > 1:
        return list(CHECKS)
    return (
        [
            "privacy",
            *(
                {
                    "ui": ["ui-lint", "ui-test", "ui-build"],
                    "py": ["unit", "lint", "backend"],
                    "stack": ["cpu", "gpu"],
                }.get(next(iter(groups), ""), [])
            ),
        ]
        if files
        else []
    )


def run(name, dry=False, timeout=300):
    cwd, args = CHECKS[name]
    row = dict(
        check=name,
        cwd=cwd,
        command=["python" if a == PY else a for a in args],
        status="planned",
    )
    if dry:
        return row
    exe = shutil.which(args[0])
    if not exe or name in ("cpu", "gpu") and not shutil.which("docker"):
        return dict(
            row,
            status="unavailable",
            diagnostic="Install " + ("docker" if exe else args[0]),
        )
    folder = ROOT / ".local" / "verification"
    folder.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=folder, delete=False, suffix=".log") as log:
        row["log"] = Path(log.name).relative_to(ROOT).as_posix()
        try:
            proc = sp.run(
                [exe, *args[1:]],
                cwd=ROOT / cwd,
                stdout=log,
                stderr=sp.STDOUT,
                timeout=timeout,
                stdin=sp.DEVNULL,
            )
        except sp.TimeoutExpired:
            return dict(row, status="failed", diagnostic="Timeout")
        except OSError:
            return dict(row, status="unavailable", diagnostic="Cannot launch command")
    if not proc.returncode:
        return dict(row, status="success", code=0)
    with open(log.name, errors="replace", encoding="utf8") as f:
        lines = f.read(65536).splitlines()
    msg = next(
        (
            s
            for s in lines
            if any(
                k in s.lower()
                for k in (
                    "error",
                    "failed",
                    "no module named",
                    "missing",
                    "review possible",
                    "broken",
                )
            )
        ),
        next((s for s in lines if s.strip()), "Inspect local log"),
    )
    return dict(
        row,
        status="unavailable" if "No module named" in msg else "failed",
        code=proc.returncode,
        diagnostic=msg[:180],
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--changed", action="store_true", required=True)
    parser.add_argument("--base", required=True)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    try:
        files, dirty = paths(args.base)
    except (OSError, sp.CalledProcessError):
        print(
            json.dumps(
                {"status": "unavailable", "diagnostic": "Check Git and base commit"}
            )
        )
        return 2
    rows = [run(n, args.dry_run) for n in plan(files)]
    if "tests/test_api.py" in files:
        rows.append(
            dict(
                check="database API",
                status="skipped",
                diagnostic="Requires disposable CI integration job",
            )
        )
    if dirty:
        rows.append(
            dict(
                check="unstaged privacy coverage",
                status="skipped",
                diagnostic="Review and stage intended changes before final verification",
            )
        )
    if args.json:
        print(
            json.dumps(
                dict(
                    files=sorted(files),
                    checks=rows,
                    status="planned"
                    if args.dry_run
                    else "skipped"
                    if not rows
                    else "complete",
                )
            )
        )
    else:
        print(len(files), "paths" if files else "paths - skipped")
        for r in rows:
            print(
                r["status"],
                r["check"],
                r.get("cwd", ""),
                *r.get("command", []),
                ascii(r.get("diagnostic", "")),
                r.get("log", ""),
            )
    return int(
        not args.dry_run and (not rows or any(r["status"] != "success" for r in rows))
    )


if __name__ == "__main__":
    sys.exit(main())
