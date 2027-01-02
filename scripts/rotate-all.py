#!/usr/bin/env python3
import argparse
import base64
import datetime
import getpass
import json
import os
import shutil
import ssl
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
import rotation_lib as lib

CORE = Path(__file__).resolve().parent.parent
ANSIBLE = Path(os.environ.get("ANSIBLE_REPO", CORE.parent / "capulus-ansible"))
REGISTER = CORE / "ops" / "token-register.yaml"
STATE = Path(os.environ.get("ROTATION_STATE", Path.home() / ".local/state/capulus-rotation.json"))
PROD_CERT = Path(os.environ.get("PROD_SEALED_CERT", Path.home() / "prod-sealed-secrets.pem"))
N8N_URL = os.environ.get("N8N_URL", "https://n8n.prod.homeserver")
CA = CORE / "pki" / "homeserver-root-ca.pem"
CACHE = {}


def run(args, stdin=None):
    try:
        result = subprocess.run(args, input=stdin, capture_output=True, text=True)
    except OSError as exc:
        raise lib.RotationError(f"{args[0]}: {exc.strerror}")
    if result.returncode != 0:
        raise lib.RotationError(f"{' '.join(args[:3])}: {result.stderr.strip()}")
    return result.stdout


def confirm(question):
    return input(f"{question} [j/N] ").strip().lower() == "j"


def hidden(prompt, twice=False, key=None):
    key = key or prompt
    if key in CACHE:
        print(f"  {prompt}: Eingabe von vorhin uebernommen")
        return CACHE[key]
    value = getpass.getpass(f"{prompt}: ")
    if not value:
        raise lib.RotationError("leere Eingabe")
    if twice and getpass.getpass(f"{prompt} (wiederholen): ") != value:
        raise lib.RotationError("Eingaben stimmen nicht ueberein")
    CACHE[key] = value
    return value


def load_entries():
    return yaml.safe_load(REGISTER.read_text(encoding="utf-8")) or []


def load_state():
    return json.loads(STATE.read_text()) if STATE.is_file() else {}


def save_state(state):
    STATE.parent.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps(state, indent=1))
    STATE.chmod(0o600)


def vault_lib(password):
    try:
        from ansible.constants import DEFAULT_VAULT_ID_MATCH
        from ansible.parsing.vault import VaultLib, VaultSecret
    except ImportError:
        raise lib.RotationError("Python-Modul ansible nicht gefunden")

    return VaultLib([(DEFAULT_VAULT_ID_MATCH, VaultSecret(password.encode()))])


def vault_checked():
    if "vault" not in CACHE:
        lib_ = vault_lib(hidden("Ansible-Vault-Passwort"))
        probe = lib.get_vault_value((ANSIBLE / "group_vars/all.yml").read_text(), "semaphore_vault_password")
        lib_.decrypt(probe)
        CACHE["vault"] = lib_
    return CACHE["vault"]


def kubeseal(value, file, secret):
    namespace, name, _ = secret.split("/")
    args = ["kubeseal", "--raw", "--namespace", namespace, "--name", name, "--from-file=/dev/stdin"]
    if "apps/prod/" in file:
        args += ["--cert", str(PROD_CERT)]
    else:
        args += ["--controller-namespace", "sealed-secrets", "--controller-name", "sealed-secrets-controller"]
    sealed = run(args, stdin=value).strip()
    if not sealed:
        raise lib.RotationError(f"kubeseal lieferte nichts fuer {namespace}/{name}")
    return sealed


def htpasswd_line(user, password):
    if shutil.which("htpasswd"):
        return run(["htpasswd", "-niB", user], stdin=password).strip()
    return f"{user}:{run(['openssl', 'passwd', '-apr1', '-stdin'], stdin=password).strip()}"


def cluster_value(secret):
    namespace, name, key = secret.split("/")
    data = json.loads(run(["kubectl", "-n", namespace, "get", "secret", name, "-o", "json"]))["data"]
    return base64.b64decode(data[key]).decode()


def require_branch(repo):
    branch = run(["git", "-C", str(repo), "branch", "--show-current"]).strip()
    if branch in ("", "main", "master"):
        raise lib.RotationError(f"{repo.name} steht auf '{branch}'. Erst einen Branch anlegen (git switch -c chore/rotation-block-N).")


def targets_of(entry, kinds):
    for value in entry["rotate"].get("values") or []:
        for target in value.get("to") or []:
            if lib.parse_target(target) in kinds:
                yield value, target


def preflight(entries, phase):
    needed = set()
    repos = set()
    kinds = ("seal", "vault") if phase == "prepare" else ("github", "n8n")
    for entry in entries:
        for _, target in targets_of(entry, kinds):
            kind = lib.parse_target(target)
            if kind == "seal":
                needed |= {"kubeseal", "kubectl"}
                repos.add(CORE)
                if "apps/prod/" in target["seal"] and not PROD_CERT.is_file():
                    raise lib.RotationError(f"PROD-Zertifikat fehlt: {PROD_CERT}")
            if kind == "vault":
                repos.add(ANSIBLE)
            if kind == "github":
                needed.add("gh")
        if phase == "activate" and lib.reads_cluster(entry):
            needed.add("kubectl")
    for tool in needed:
        if not shutil.which(tool):
            raise lib.RotationError(f"{tool} nicht gefunden")
    for repo in repos:
        require_branch(repo)
    if "gh" in needed:
        run(["gh", "auth", "status"])


def collect(entry, wanted):
    values = {}
    for value in entry["rotate"].get("values") or []:
        if not wanted(value):
            continue
        if value.get("gen"):
            values[value["id"]] = lib.GENERATORS[value["gen"]]()
        else:
            key = value.get("shared") or f"{entry['id']}.{value['id']}"
            values[value["id"]] = hidden(value["ask"], value.get("twice", False), key)
    return values


def has_repo_target(value):
    return any(lib.parse_target(t) in ("seal", "vault") for t in value.get("to") or [])


def prepare_entry(entry, dry_run):
    spec = entry["rotate"]
    print(f"\n== {entry['id']} (Block {spec['block']})")
    if not any(has_repo_target(v) for v in spec.get("values") or []):
        print("  nichts im Repo zu aendern, alles passiert in 'activate'")
        return None
    if dry_run:
        for value, target in targets_of(entry, ("seal", "vault", "github", "n8n")):
            kind = lib.parse_target(target)
            print(f"  {value['id']}: {kind} {target[kind]}")
        return None
    if spec.get("before"):
        print(f"  Vorher: {spec['before']}")
        if not confirm("  Erledigt?"):
            return None
    needs_all = {field for _, t in targets_of(entry, ("seal", "vault")) for field in lib.FIELD.findall(t.get("fmt", ""))}
    values = collect(entry, lambda v: has_repo_target(v) or v["id"] in needs_all)
    files = {}
    sources = {}
    for value, target in targets_of(entry, ("seal", "vault")):
        plain = lib.render(target.get("fmt", "{%s}" % value["id"]), values)
        if "htpasswd" in target:
            plain = htpasswd_line(target["htpasswd"], plain)
        if lib.parse_target(target) == "seal":
            file, _, path = target["seal"].partition("#")
            source = CORE / file
            text = files.get(source) or source.read_text(encoding="utf-8")
            sealed = kubeseal(plain, file, target["secret"])
            files[source] = lib.set_yaml_value(text, path, sealed)
            if value.get("gen") and "fmt" not in target and "htpasswd" not in target:
                sources[value["id"]] = {"secret": target["secret"], "cipher": sealed}
        else:
            file, _, name = target["vault"].partition("#")
            source = ANSIBLE / file
            text = files.get(source) or source.read_text(encoding="utf-8")
            encrypted = vault_checked().encrypt(plain).decode()
            files[source] = lib.set_vault_value(text, name, encrypted)
            if value.get("gen"):
                sources.setdefault(value["id"], {"vault": target["vault"], "cipher": lib.get_vault_value(files[source], name)})
    for path, text in files.items():
        lib.write_atomic(path, text)
        print(f"  geschrieben: {path}")
    return {"phase": "prepared", "sources": sources, "date": datetime.date.today().isoformat()}


def n8n_token():
    return os.environ.get("N8N_API_KEY") or hidden("n8n API-Key")


def n8n_update(credential, field, value):
    request = urllib.request.Request(
        f"{N8N_URL}/api/v1/credentials/{credential}",
        data=json.dumps({"data": {field: value}, "isPartialData": True}).encode(),
        headers={"X-N8N-API-KEY": n8n_token(), "Content-Type": "application/json"},
        method="PATCH",
    )
    context = ssl.create_default_context(cafile=str(CA))
    try:
        with urllib.request.urlopen(request, timeout=20, context=context):
            pass
    except urllib.error.URLError as exc:
        raise lib.RotationError(f"n8n {credential}: {exc}")


def require_synced(secret, cipher):
    namespace, name, key = secret.split("/")
    sealed = json.loads(run(["kubectl", "-n", namespace, "get", "sealedsecret", name, "-o", "json"]))
    conditions = sealed.get("status", {}).get("conditions", [])
    current = sealed.get("status", {}).get("observedGeneration") == sealed["metadata"].get("generation")
    synced = any(c.get("type") == "Synced" and c.get("status") == "True" for c in conditions)
    if sealed["spec"]["encryptedData"].get(key) != cipher or not (current and synced):
        raise lib.RotationError("im Cluster steht noch der alte Wert: erst PR mergen und ArgoCD-Sync abwarten")


def deployed_value(source):
    if "secret" in source:
        require_synced(source["secret"], source["cipher"])
        return cluster_value(source["secret"])
    file, _, name = source["vault"].partition("#")
    if lib.get_vault_value((ANSIBLE / file).read_text(), name) != source["cipher"]:
        raise lib.RotationError(f"{name} in {file} ist nicht mehr der Wert aus 'prepare'")
    return vault_checked().decrypt(source["cipher"]).decode()


def activate_entry(entry, record, dry_run):
    spec = entry["rotate"]
    live = list(targets_of(entry, ("github", "n8n")))
    has_repo = any(has_repo_target(v) for v in spec.get("values") or [])
    print(f"\n== {entry['id']} (Block {spec['block']})")
    if dry_run:
        for value, target in live:
            kind = lib.parse_target(target)
            print(f"  {value['id']}: {kind} {target[kind]}")
        for key in ("command", "after"):
            if spec.get(key):
                print(f"  {key}: {spec[key]}")
        return None
    if has_repo and not record:
        print("  zuerst 'prepare' ausfuehren")
        return None
    if spec.get("before") and not has_repo:
        print(f"  Vorher: {spec['before']}")
        if not confirm("  Erledigt?"):
            return None
    values = {}
    for value in spec.get("values") or []:
        source = (record or {}).get("sources", {}).get(value["id"])
        used = [t for v, t in live if v["id"] == value["id"]]
        if not used:
            continue
        if source:
            values[value["id"]] = deployed_value(source)
        else:
            if has_repo_target(value):
                print(f"  {value['id']}: denselben Wert wie bei 'prepare' eingeben")
            values.update(collect({"id": entry["id"], "rotate": {"values": [value]}}, lambda _: True))
    for value, target in live:
        plain = lib.render(target.get("fmt", "{%s}" % value["id"]), values)
        if lib.parse_target(target) == "n8n":
            credential, _, field = target["n8n"].partition("#")
            n8n_update(credential, field, plain)
            print(f"  n8n-Credential {credential} aktualisiert")
        else:
            repo, _, name = target["github"].partition("#")
            run(["gh", "secret", "set", name, "-R", repo], stdin=plain)
            print(f"  GitHub-Secret {name} in {repo} gesetzt")
    if spec.get("command"):
        print(f"  Jetzt ausfuehren: {spec['command']}")
    if spec.get("after"):
        print(f"  Danach: {spec['after']}")
    return {**(record or {}), "phase": "activated"}


def finish_entry(entry, state):
    print(f"\n== {entry['id']}")
    if state.get(entry["id"], {}).get("phase") != "activated":
        print("  uebersprungen: erst 'activate' ausfuehren")
        return
    if not confirm("  Neuer Wert laeuft, alter ist widerrufen?"):
        return
    today = datetime.date.today()
    record = state.get(entry["id"], {})
    issued = datetime.date.fromisoformat(record.get("date", today.isoformat()))
    expires = lib.default_expiry(issued, entry["max_age_days"])
    if entry["rotate"].get("expiry") == "ask":
        answer = input(f"  Echtes Ablaufdatum JJJJ-MM-TT [{expires}]: ").strip()
        expires = datetime.date.fromisoformat(answer) if answer else expires
    text = lib.set_register_dates(REGISTER.read_text(encoding="utf-8"), entry["id"], issued, expires)
    lib.write_atomic(REGISTER, text)
    state[entry["id"]] = {"phase": "done"}
    save_state(state)
    print(f"  Register: issued {issued}, expires {expires}")


def rekey_vault(dry_run):
    require_branch(ANSIBLE)
    old = vault_checked()
    new_password = None if dry_run else hidden("Neues Vault-Passwort", twice=True)
    new = None if dry_run else vault_lib(new_password)
    files = run(["git", "-C", str(ANSIBLE), "ls-files", "*.yml", "*.yaml"]).split()
    changed = {}
    total = 0
    for name in files:
        path = ANSIBLE / name
        text = path.read_text(encoding="utf-8")
        if text.startswith("$ANSIBLE_VAULT"):
            plain = old.decrypt(text)
            count = 1
            result = text if dry_run else new.encrypt(plain).decode()
        else:
            result, count = lib.rekey_text(
                text,
                lambda cipher: old.decrypt(cipher).decode(),
                (lambda plain: "x") if dry_run else (lambda plain: new.encrypt(plain).decode()),
                None if dry_run else {"semaphore_vault_password": new_password},
            )
        if count:
            total += count
            changed[path] = result
            print(f"{name}: {count}")
    if dry_run:
        print(f"{total} Werte lassen sich entschluesseln, nichts geschrieben")
        return
    for path, text in changed.items():
        lib.write_atomic(path, text)
    print(f"{total} Werte neu verschluesselt. Neues Passwort im Passwort-Manager und in Semaphore hinterlegen.")


def select(entries, args):
    if args.only:
        chosen = [e for e in entries if e["id"] in args.only]
        missing = set(args.only) - {e["id"] for e in chosen}
        if missing:
            raise lib.RotationError(f"unbekannt: {', '.join(sorted(missing))}")
    elif args.block:
        chosen = [e for e in entries if e.get("rotate", {}).get("block") == args.block]
    else:
        raise lib.RotationError("--block oder --only angeben")
    return [e for e in chosen if "skip" not in e.get("rotate", {})]


def status(entries, state):
    for entry in sorted(entries, key=lambda e: (e.get("rotate", {}).get("block", 0), e["id"])):
        spec = entry.get("rotate", {})
        phase = "ausgenommen" if "skip" in spec else state.get(entry["id"], {}).get("phase", "offen")
        print(f"{spec.get('block', '-')}  {phase:12} {entry['id']}")


def main():
    parser = argparse.ArgumentParser(description="Secrets-Rotationsrunde")
    parser.add_argument("phase", choices=["status", "check", "prepare", "activate", "done", "rekey-vault"])
    parser.add_argument("--block", type=int)
    parser.add_argument("--only", action="append")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    entries = load_entries()
    state = load_state()
    if args.phase == "status":
        status(entries, state)
        return 0
    if args.phase == "check":
        problems = [p for e in entries for p in lib.validate_entry(e, CORE)]
        for problem in problems:
            print(problem)
        print(f"{len(entries)} Eintraege, {len(problems)} Probleme", file=sys.stderr)
        return 1 if problems else 0
    if args.phase == "rekey-vault":
        rekey_vault(args.dry_run)
        return 0
    chosen = select(entries, args)
    if args.phase == "done":
        for entry in chosen:
            finish_entry(entry, state)
        return 0
    if not args.dry_run:
        preflight(chosen, args.phase)
    failed = []
    for entry in chosen:
        record = state.get(entry["id"])
        if record and not args.only and (args.phase == "prepare" or record["phase"] != "prepared"):
            continue
        try:
            if args.phase == "prepare":
                result = prepare_entry(entry, args.dry_run)
            else:
                result = activate_entry(entry, record, args.dry_run)
        except lib.RotationError as exc:
            print(f"  Fehler: {exc}")
            failed.append(entry["id"])
            continue
        if result:
            state[entry["id"]] = result
            save_state(state)
    if failed:
        print(f"\nFehlgeschlagen: {', '.join(failed)}")
    return 1 if failed else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except lib.RotationError as exc:
        print(f"Fehler: {exc}", file=sys.stderr)
        sys.exit(1)
    except KeyboardInterrupt:
        sys.exit(130)
