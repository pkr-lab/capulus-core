import datetime
import json
import os
import re
import secrets
import tempfile

GENERATORS = {
    "hex24": lambda: secrets.token_hex(24),
    "hex32": lambda: secrets.token_hex(32),
    "password": lambda: re.sub(r"[-_]", "", secrets.token_urlsafe(48))[:32],
    "garage-access": lambda: "GK" + secrets.token_hex(12),
}
TARGET_KINDS = ("seal", "vault", "github", "n8n")
KEY_LINE = re.compile(r"""^( *)(?:- )?("[^"]*"|'[^']*'|[^\s:#'"{][^:]*?):(\s|$)""")
FIELD = re.compile(r"\{([a-z0-9_]+)\}")


class RotationError(Exception):
    pass


def render(template, values):
    def pick(match):
        if match.group(1) not in values:
            raise RotationError(f"unbekannter Platzhalter {{{match.group(1)}}}")
        return values[match.group(1)]

    return FIELD.sub(pick, template)


def find_yaml_leaf(lines, path):
    wanted = path.split("/")
    stack = []
    hits = []
    for index, line in enumerate(lines):
        match = KEY_LINE.match(line)
        if not match:
            continue
        indent = len(match.group(1))
        while stack and stack[-1][0] >= indent:
            stack.pop()
        stack.append((indent, match.group(2).strip("\"'")))
        if [key for _, key in stack] == wanted:
            hits.append(index)
    if len(hits) != 1:
        raise RotationError(f"{path}: {len(hits)} Treffer statt genau einem")
    return hits[0]


def set_yaml_value(text, path, value):
    lines = text.split("\n")
    index = find_yaml_leaf(lines, path)
    match = KEY_LINE.match(lines[index])
    head = lines[index][: match.end(2) + 1]
    lines[index] = f"{head} {json.dumps(value)}"
    return "\n".join(lines)


def vault_block_pattern(name):
    return re.compile(
        rf"^(?P<indent> *){re.escape(name)}: *!vault *\|-?\n(?P<body>(?:(?P=indent) +\S[^\n]*\n?)+)",
        re.MULTILINE,
    )


ANY_VAULT_BLOCK = re.compile(
    r"^(?P<indent> *)(?P<head>[^\n]*?!vault *\|-?)\n(?P<body>(?:(?P=indent) +\S[^\n]*\n?)+)",
    re.MULTILINE,
)


def vault_body(indent, encrypted):
    pad = indent + "  "
    return "".join(f"{pad}{line.strip()}\n" for line in encrypted.strip().split("\n"))


def block_ciphertext(body):
    return "\n".join(line.strip() for line in body.strip().split("\n")) + "\n"


def set_vault_value(text, name, encrypted):
    matches = list(vault_block_pattern(name).finditer(text))
    if len(matches) != 1:
        raise RotationError(f"Vault-Variable {name}: {len(matches)} Treffer statt genau einem")
    match = matches[0]
    body = vault_body(match.group("indent"), encrypted)
    return text[: match.start("body")] + body + text[match.end("body"):]


def get_vault_value(text, name):
    match = vault_block_pattern(name).search(text)
    if not match:
        raise RotationError(f"Vault-Variable {name} nicht gefunden")
    return block_ciphertext(match.group("body"))


def rekey_text(text, decrypt, encrypt, override=None):
    override = override or {}

    def replace(match):
        head = match.group("head")
        name = head.split(":", 1)[0].strip().lstrip("- ")
        plain = decrypt(block_ciphertext(match.group("body")))
        if name in override:
            plain = override[name]
        return f"{match.group('indent')}{head}\n" + vault_body(match.group("indent"), encrypt(plain))

    return ANY_VAULT_BLOCK.subn(replace, text)


def set_register_dates(text, entry_id, issued, expires):
    lines = text.split("\n")
    try:
        start = lines.index(f"- id: {entry_id}")
    except ValueError:
        raise RotationError(f"{entry_id} steht nicht im Register")
    end = next((i for i in range(start + 1, len(lines)) if lines[i].startswith("- id:")), len(lines))
    for key, value in (("issued", issued), ("expires", expires)):
        hits = [i for i in range(start, end) if lines[i].startswith(f"  {key}:")]
        if len(hits) != 1:
            raise RotationError(f"{entry_id}: Zeile {key} fehlt")
        lines[hits[0]] = f'  {key}: "{value.isoformat()}"'
    return "\n".join(lines)


def default_expiry(issued, max_age_days):
    return issued + datetime.timedelta(days=max_age_days)


def write_atomic(path, text):
    mode = path.stat().st_mode & 0o777
    handle, temp = tempfile.mkstemp(dir=path.parent, prefix=".rotate-")
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as out:
            out.write(text)
        os.chmod(temp, mode)
        os.replace(temp, path)
    except BaseException:
        os.unlink(temp)
        raise


def parse_target(target):
    kinds = [kind for kind in TARGET_KINDS if kind in target]
    if len(kinds) != 1:
        raise RotationError(f"Ziel braucht genau eines von {', '.join(TARGET_KINDS)}: {target}")
    return kinds[0]


def reads_cluster(entry):
    for value in entry["rotate"].get("values") or []:
        kinds = {parse_target(target) for target in value.get("to") or []}
        if value.get("gen") and "seal" in kinds and kinds & {"github", "n8n"}:
            return True
    return False


def validate_entry(entry, core_root):
    problems = []
    name = entry.get("id")
    spec = entry.get("rotate")
    if not isinstance(spec, dict):
        return [f"{name}: rotate fehlt"]
    if "skip" in spec:
        return []
    if spec.get("block") not in range(1, 7):
        problems.append(f"{name}: rotate.block muss 1 bis 6 sein")
    values = spec.get("values") or []
    if not values and not spec.get("before") and not spec.get("after") and not spec.get("command"):
        problems.append(f"{name}: rotate braucht values, before, after, command oder skip")
    ids = set()
    for value in values:
        key = value.get("id")
        ids.add(key)
        if not key or not FIELD.fullmatch("{%s}" % key):
            problems.append(f"{name}: values.id fehlt oder ungueltig: {key!r}")
        if bool(value.get("gen")) == bool(value.get("ask")):
            problems.append(f"{name}.{key}: genau eines von gen oder ask")
        if value.get("gen") and value["gen"] not in GENERATORS:
            problems.append(f"{name}.{key}: unbekannter Generator {value['gen']}")
    for value in values:
        targets = value.get("to") or []
        for target in targets:
            try:
                kind = parse_target(target)
                for field in FIELD.findall(target.get("fmt", "")):
                    if field not in ids:
                        raise RotationError(f"unbekannter Platzhalter {{{field}}}")
                if kind == "seal":
                    file, _, path = target["seal"].partition("#")
                    if target.get("secret", "").count("/") != 2:
                        raise RotationError(f"secret muss namespace/name/key sein: {target.get('secret')}")
                    source = core_root / file
                    if not source.is_file():
                        raise RotationError(f"Datei fehlt: {file}")
                    find_yaml_leaf(source.read_text(encoding="utf-8").split("\n"), path)
                elif "#" not in target[kind]:
                    raise RotationError(f"{kind} braucht die Form ziel#name: {target[kind]}")
            except RotationError as exc:
                problems.append(f"{name}.{value.get('id')}: {exc}")
        kinds = [parse_target(t) for t in targets if sum(k in t for k in TARGET_KINDS) == 1]
        if value.get("gen") and ({"github", "n8n"} & set(kinds)) and not ({"seal", "vault"} & set(kinds)):
            problems.append(f"{name}.{value.get('id')}: erzeugte Werte brauchen seal oder vault als Quelle")
    return problems
