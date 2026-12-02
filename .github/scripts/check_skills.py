import argparse, pathlib, re, sys
import yaml

ALLOWED = {"name", "description", "license", "compatibility", "allowed-tools", "metadata"}
MAX_DESCRIPTION = 1024

parser = argparse.ArgumentParser()
parser.add_argument("pattern", help="glob of the SKILL.md files, e.g. 'skills/*/SKILL.md'")
parser.add_argument("--extra-keys", default="", help="comma-separated frontmatter keys the agent reads besides the standard ones")
args = parser.parse_args()
allowed = ALLOWED | {key for key in args.extra_keys.split(",") if key}

files = sorted(pathlib.Path(".").glob(args.pattern))
if not files:
    sys.exit(f"no SKILL.md found for {args.pattern}")

problems = []
for path in files:
    text = path.read_text(encoding="utf-8")
    match = re.match(r"---\n(.*?)\n---", text, re.S)
    if not match:
        problems.append(f"{path}: no frontmatter")
        continue
    try:
        front = yaml.safe_load(match.group(1)) or {}
    except yaml.YAMLError as error:
        problems.append(f"{path}: the frontmatter is not valid YAML ({str(error).splitlines()[0]}, line {getattr(error, 'problem_mark', None) and error.problem_mark.line + 1})")
        continue
    extra = set(front) - allowed
    if extra:
        problems.append(f"{path}: unexpected frontmatter keys {sorted(extra)}")
    if front.get("name") != path.parent.name:
        problems.append(f"{path}: name {front.get('name')!r} is not the folder name {path.parent.name!r}")
    description = front.get("description")
    if not isinstance(description, str) or not description.strip():
        problems.append(f"{path}: description is missing")
    elif len(description) > MAX_DESCRIPTION:
        problems.append(f"{path}: description has {len(description)} characters (limit {MAX_DESCRIPTION})")
    metadata = front.get("metadata") or {}
    if not isinstance(metadata, dict) or not all(isinstance(value, str) for value in metadata.values()):
        problems.append(f"{path}: metadata must be a map of strings")
    elif "sources-file" in metadata and not (path.parent / metadata["sources-file"]).is_file():
        problems.append(f"{path}: sources-file {metadata['sources-file']} does not exist")

for problem in problems:
    print(problem)
print(f"{len(files)} skill(s) checked, {len(problems)} problem(s)")
sys.exit(1 if problems else 0)
