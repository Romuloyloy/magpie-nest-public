"""Validate the Git index without printing sensitive matches."""
import re
import subprocess
import sys
from pathlib import PurePosixPath
from posixpath import normpath


def git(*args):
    return subprocess.check_output(["git", *args])


required = {
    "README.md": "# Yellow Magpie Nest",
    "AGENTS.md": "design review",
    "docs/SPEC.md": "abstained",
    "docs/ARCHITECTURE.md": "pgvector",
    "docs/EVALUATION.md": "held-out",
    "docs/TASKS.md": "Checkpoint 0",
    ".env.example": "MODEL_CONTEXT=",
    ".gitignore": "!.env.example",
}
privacy = re.compile(
    r"(?i)(?:\b[a-z]:[\\/]|/(?:home|users)/|[\w.+-]+@[\w.-]+\.[a-z]+"
    r"|\b(?:\d{1,3}\.){3}\d{1,3}\b|-----BEGIN [A-Z ]*PRIVATE KEY"
    r"|gh[pousr]_[\w]{20,}|github_pat_\w{20,}|AKIA[A-Z0-9]{16}"
    r"|sk-[\w-]{20,}|(?:password|secret|token|api[_-]?key|username|hostname)"
    r"""\s*[:=][ \t]*["']?[^\s"']+)"""
)
files = {}
for raw in git("ls-files", "-z").split(b"\0"):
    if not raw:
        continue
    path = raw.decode()
    name = PurePosixPath(path).name
    if name != ".env.example" and (name == ".env" or name.startswith(".env.")):
        sys.exit("Local environment file tracked")
    data = git("show", ":" + path)
    if b"\0" in data or privacy.search(path):
        sys.exit("Unexpected binary or sensitive filename")
    files[path] = data.decode("utf-8-sig")
    checked = files[path]
    if path == "compose.yaml":
        # Native Compose requires a numeric loopback address.
        checked = checked.replace('host_ip: "' + ".".join(("127", "0", "0", "1")) + '"', "")
    if privacy.search(checked):
        sys.exit(f"Review possible sensitive content in {path}")

for path, marker in required.items():
    if marker not in files.get(path, ""):
        sys.exit(f"Missing file or required content in {path}")

for path, body in files.items():
    if path.endswith(".md"):
        for link in re.findall(r"\]\(([^)#]+)", body):
            if "://" not in link and normpath(PurePosixPath(path).parent / link) not in files:
                sys.exit(f"Broken relative link in {path}")
print(f"Checked {len(files)} tracked files")
