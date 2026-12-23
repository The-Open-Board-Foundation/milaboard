"""Print the next production version for the checked-out main commit."""

import re
import subprocess


def git(*args):
    return subprocess.check_output(["git", *args], encoding="utf-8", errors="replace").strip()


def next_version():
    tags = git("tag", "--list", "v*", "--sort=-version:refname").splitlines()
    stable = re.compile(r"v(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}")
    base = next((tag for tag in tags if stable.fullmatch(tag)), None)
    if base is None:
        return "0.1.0"

    subprocess.run(["git", "merge-base", "--is-ancestor", base, "HEAD"], check=True)
    if git("rev-parse", base + "^{commit}") == git("rev-parse", "HEAD"):
        raise SystemExit("This commit already has a production tag.")

    major, minor, patch = map(int, base[1:].split("."))
    messages = git("log", "-z", "--format=%B", base + "..HEAD").split("\0")
    feature = False
    for message in messages:
        if re.match(r"[\w-]+(?:\([^\n)]*\))?!: ", message) or re.search(
            r"^BREAKING[ -]CHANGE: ", message, re.MULTILINE
        ):
            return f"{major + 1}.0.0"
        if re.match(r"feat(?:\([^\n)]*\))?: ", message):
            feature = True
    if feature:
        return f"{major}.{minor + 1}.0"
    return f"{major}.{minor}.{patch + 1}"


if __name__ == "__main__":
    print(next_version())
