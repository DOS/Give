#!/usr/bin/env python3
"""Plan, prepare, verify, and validate prebuilt Vercel builds split across dos-ci and deploy stages.

Stage 1 (``dos-ci``): builds ``.vercel/output`` with zero ``VERCEL_TOKEN`` and zero runtime
secrets, using only validated ``NEXT_PUBLIC_*`` configuration and a synthetic
``.vercel/project.json``.

Stage 2 (GitHub Environment): validates the archived artifact before running
``vercel deploy --prebuilt``, verifies the deployment status (``readyState == READY``,
``source == cli``), and assigns canonical aliases.
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import json
import os
import posixpath
import re
import shutil
import subprocess
import sys
import tarfile
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Mapping, Sequence
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

ORG_ID = "team_HGatbNEe3A74tYFu2H8ESoAj"
ORG_SLUG = "metados"
DEPLOYABLE_BRANCHES = frozenset({"dev", "main"})
ZERO_SHA = "0" * 40
SHA_RE = re.compile(r"^[0-9a-f]{40}\Z")
ENV_KEY_RE = re.compile(r"^NEXT_PUBLIC_[A-Z0-9_]+\Z")
DEPLOYMENT_ID_RE = re.compile(r"^(?!dpl_)[A-Za-z0-9_-]{1,32}\Z")
GA_MEASUREMENT_ID_RE = re.compile(r"^G-[A-Z0-9]{6,20}\Z")
DEPLOY_URL_RE = re.compile(r"^https://([A-Za-z0-9.-]+\.vercel\.app)\Z")

# Supabase project isolation: preview/beta must never target prod, and prod must never target beta.
PRODUCTION_SUPABASE_HOSTS = frozenset({"gulptwduchsjcsbndmua.supabase.co", "dos.supabase.co"})
BETA_SUPABASE_HOSTS = frozenset({"oyajkbadsykigtfrpdpg.supabase.co"})
BETA_SUPABASE_URL = "https://oyajkbadsykigtfrpdpg.supabase.co"
PROD_SUPABASE_URL = "https://gulptwduchsjcsbndmua.supabase.co"
BETA_OAUTH_SITE_URL = "https://give-git-dev-metados.vercel.app"
PROD_SITE_URL = "https://give.vn"

# Tracked example templates (e.g., apps/web/.env.example) traced by vercel build --standalone under .vercel/output/.
ALLOWED_DOTENV_TEMPLATE_NAMES = frozenset({".env.example", ".env.sample", ".env.template"})

# Defensive prefix guard against accidentally placing server credentials into public build vars.
FORBIDDEN_SECRET_PREFIXES = (
    "sb_secret_",
    "sbp_",
    "dos_sk_",
    "dos_mk_",
    "sk_live_",
    "sk_test_",
    "rk_live_",
    "rk_test_",
    "whsec_",
    "ghp_",
    "gho_",
    "ghu_",
    "ghs_",
    "ghr_",
    "github_pat_",
    "vcp_",
    "xoxb-",
    "xoxp-",
    "-----BEGIN ",
)

BUILD_ONLY_PLACEHOLDERS: dict[str, str] = {
    "NEXT_PUBLIC_SITE_URL": BETA_OAUTH_SITE_URL,
    "NEXT_PUBLIC_SUPABASE_ANON_KEY": "build-only-placeholder-anon-key",
}


@dataclass(frozen=True)
class VercelAppSpec:
    name: str
    code: str
    project_id: str
    org_id: str
    root_directory: str
    node_version: str
    beta_domain: str
    beta_aliases: tuple[str, ...]
    prod_domain: str
    smoke_mode: str
    watch_specs: tuple[str, ...]
    default_public_env: Mapping[str, Mapping[str, str]]
    required_public_vars: tuple[str, ...]
    optional_public_vars: tuple[str, ...] = ()

    @property
    def allowed_public_vars(self) -> frozenset[str]:
        return frozenset((*self.required_public_vars, *self.optional_public_vars))


COMMON_WORKSPACE_SPECS = (
    ".gitattributes",
    ".nvmrc",
    ".vercelignore",
    "package.json",
    "packages/**",
    "patches/**",
    "pnpm-*",
    "turbo.json",
)

APPS: dict[str, VercelAppSpec] = {
    "give": VercelAppSpec(
        name="give",
        code="gv",
        project_id="prj_lz4p7y7OymMFx3Wy6nZUTxeb2pjG",
        org_id=ORG_ID,
        root_directory="apps/web",
        node_version="24.x",
        beta_domain="beta.give.vn",
        beta_aliases=("beta.give.vn", "give-git-dev-metados.vercel.app"),
        prod_domain="give.vn",
        smoke_mode="http-200",
        watch_specs=(
            "apps/web/**",
            *COMMON_WORKSPACE_SPECS,
        ),
        default_public_env={
            "preview": {
                "NEXT_PUBLIC_SITE_URL": BETA_OAUTH_SITE_URL,
                "NEXT_PUBLIC_SUPABASE_URL": BETA_SUPABASE_URL,
            },
            "production": {
                "NEXT_PUBLIC_SITE_URL": PROD_SITE_URL,
                "NEXT_PUBLIC_SUPABASE_URL": PROD_SUPABASE_URL,
            },
        },
        required_public_vars=(
            "NEXT_PUBLIC_SITE_URL",
            "NEXT_PUBLIC_SUPABASE_URL",
            "NEXT_PUBLIC_SUPABASE_ANON_KEY",
        ),
        optional_public_vars=(
            "NEXT_PUBLIC_GA_MEASUREMENT_ID",
        ),
    ),
}


def parse_bool(value: str | bool) -> bool:
    if isinstance(value, bool):
        return value
    lowered = value.strip().lower()
    if lowered in {"1", "true", "yes", "on"}:
        return True
    if lowered in {"0", "false", "no", "off", ""}:
        return False
    raise ValueError(f"invalid boolean value: {value!r}")


def parse_app_selection(raw: str) -> list[VercelAppSpec]:
    cleaned = raw.strip()
    if not cleaned or cleaned.lower() == "all":
        return list(APPS.values())
    tokens = [token.strip() for token in re.split(r"[\s,]+", cleaned) if token.strip()]
    unknown = [token for token in tokens if token not in APPS]
    if unknown:
        raise ValueError(f"unknown Vercel app(s): {', '.join(unknown)} (expected one of {', '.join(APPS)})")
    seen: set[str] = set()
    selected: list[VercelAppSpec] = []
    for token in tokens:
        if token not in seen:
            seen.add(token)
            selected.append(APPS[token])
    return selected


def _normalize_repo_path(repo_path: str) -> str:
    normalized = repo_path.replace("\\", "/")
    while normalized.startswith("./"):
        normalized = normalized[2:]
    return normalized


def _spec_matches_path(spec: str, repo_path: str) -> bool:
    normalized = _normalize_repo_path(repo_path).lstrip("/")
    if spec.endswith("/**"):
        prefix = spec[:-3]
        return normalized == prefix or normalized.startswith(prefix + "/")
    if "*" in spec:
        regex = re.escape(spec).replace(r"\*\*", ".*").replace(r"\*", "[^/]*")
        return re.fullmatch(regex, normalized) is not None
    return normalized == spec


def match_changed_apps(changed_paths: Sequence[str], candidates: Sequence[VercelAppSpec]) -> list[VercelAppSpec]:
    matched: list[VercelAppSpec] = []
    for spec in candidates:
        if any(_spec_matches_path(pattern, path) for path in changed_paths for pattern in spec.watch_specs):
            matched.append(spec)
    return matched


def _git_commit_exists(repo_root: Path, rev: str) -> bool:
    probe = subprocess.run(
        ["git", "cat-file", "-e", f"{rev}^{{commit}}"],
        cwd=repo_root,
        capture_output=True,
        text=True,
    )
    return probe.returncode == 0


def resolve_changed_paths(repo_root: Path, before: str, sha: str) -> list[str] | None:
    """Return changed paths for ``before..sha`` (or ``sha^..sha`` when ``before`` is empty/zero), else None."""
    base_rev = ""
    cleaned_before = (before or "").strip()
    if cleaned_before and cleaned_before != ZERO_SHA:
        if not SHA_RE.match(cleaned_before) or not _git_commit_exists(repo_root, cleaned_before):
            return None
        base_rev = cleaned_before
    elif SHA_RE.match(sha or "") and _git_commit_exists(repo_root, f"{sha}^"):
        base_rev = f"{sha}^"
    if not base_rev:
        return None
    diff = subprocess.run(
        ["git", "diff", "--name-only", base_rev, sha],
        cwd=repo_root,
        capture_output=True,
        text=True,
    )
    if diff.returncode != 0:
        return None
    return [line.strip() for line in diff.stdout.splitlines() if line.strip()]


def build_synthetic_project_json(spec: VercelAppSpec) -> dict[str, object]:
    return {
        "orgId": spec.org_id,
        "projectId": spec.project_id,
        "settings": {
            "framework": "nextjs",
            "rootDirectory": spec.root_directory,
            "installCommand": ":",
            "buildCommand": None,
            "outputDirectory": None,
            "nodeVersion": spec.node_version,
            "sourceFilesOutsideRootDirectory": True,
        },
    }


def make_deployment_id(app_name: str, run_id: str, run_attempt: str, sha: str) -> str:
    spec = APPS[app_name]
    sanitized_run = re.sub(r"[^A-Za-z0-9_-]", "", run_id) or "0"
    sanitized_attempt = re.sub(r"[^A-Za-z0-9_-]", "", run_attempt) or "1"
    candidate = f"gh-{spec.code}-{sanitized_run}-{sanitized_attempt}-{sha[:7]}"
    if len(candidate) > 32:
        digest = hashlib.sha256(f"{app_name}:{run_id}:{run_attempt}:{sha}".encode("utf-8")).hexdigest()[:24]
        candidate = f"gh-{spec.code}-{digest}"
    if not DEPLOYMENT_ID_RE.match(candidate):
        raise ValueError(f"invalid deploymentId generated: {candidate!r}")
    return candidate


def _validate_public_env_map(
    raw_map: Mapping[object, object],
    context: str,
    allowed_keys: frozenset[str] | None = None,
) -> dict[str, str]:
    validated: dict[str, str] = {}
    for key, value in raw_map.items():
        if not isinstance(key, str) or not ENV_KEY_RE.match(key):
            raise ValueError(f"{context}: only NEXT_PUBLIC_* keys are allowed on dos-ci (got {key!r})")
        if allowed_keys is not None and key not in allowed_keys:
            raise ValueError(
                f"{context}: unsupported public env key {key!r} (allowed: {', '.join(sorted(allowed_keys))})"
            )
        if not isinstance(value, str):
            raise ValueError(f"{context}: {key} must be a JSON string")
        if "\n" in value or "\r" in value:
            raise ValueError(f"{context}: {key} cannot contain newlines")
        stripped = value.strip()
        if any(stripped.startswith(prefix) for prefix in FORBIDDEN_SECRET_PREFIXES):
            raise ValueError(f"{context}: {key} looks like a secret credential and is refused on dos-ci")
        validated[key] = value
    return validated


def parse_public_env_json(raw_json: str, app_name: str) -> dict[str, str]:
    if not raw_json.strip():
        return {}
    if app_name not in APPS:
        raise ValueError(f"unknown Vercel app: {app_name!r}")
    spec = APPS[app_name]
    parsed = json.loads(raw_json)
    if not isinstance(parsed, dict):
        raise ValueError("public env JSON must be an object")
    if not parsed:
        return {}

    allowed_sections = {"shared", *APPS.keys()}
    keys = set(parsed.keys())

    # Support either multi-app section objects ({"shared": {...}, "give": {...}})
    # or a flat single-app map of allowed NEXT_PUBLIC_* keys for Give.
    if keys.issubset(allowed_sections):
        merged: dict[str, str] = {}
        for section in ("shared", app_name):
            if section in parsed:
                block = parsed[section]
                if not isinstance(block, dict):
                    raise ValueError(f"VERCEL_PUBLIC_ENV_JSON.{section} must be a JSON object")
                merged.update(
                    _validate_public_env_map(
                        block,
                        f"VERCEL_PUBLIC_ENV_JSON.{section}",
                        allowed_keys=spec.allowed_public_vars,
                    )
                )
        return merged

    if all(isinstance(k, str) and ENV_KEY_RE.match(k) for k in keys) and not (keys & allowed_sections):
        return _validate_public_env_map(
            parsed,
            "VERCEL_PUBLIC_ENV_JSON",
            allowed_keys=spec.allowed_public_vars,
        )

    unknown_top = sorted(str(k) for k in parsed if k not in allowed_sections)
    raise ValueError(
        f"VERCEL_PUBLIC_ENV_JSON contains unknown top-level key(s): {', '.join(unknown_top)} "
        f"(allowed sections: shared, {', '.join(APPS)}; or allowed keys: {', '.join(sorted(spec.allowed_public_vars))})"
    )


def assert_non_production_supabase(deploy_target: str, env_map: Mapping[str, str]) -> None:
    """Enforce strict Supabase project isolation between preview/beta and production builds."""
    url = env_map.get("NEXT_PUBLIC_SUPABASE_URL", "").strip()
    if not url:
        return
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower().rstrip(".")
    if parsed.scheme != "https" or not host:
        raise ValueError(
            f"Build ({deploy_target}) requires an https:// NEXT_PUBLIC_SUPABASE_URL (got {url!r})"
        )
    if deploy_target != "production":
        if host in PRODUCTION_SUPABASE_HOSTS:
            raise ValueError(
                f"Non-production build ({deploy_target}) cannot use production NEXT_PUBLIC_SUPABASE_URL host {host}"
            )
    else:
        if host in BETA_SUPABASE_HOSTS or host not in PRODUCTION_SUPABASE_HOSTS:
            raise ValueError(
                f"Production build cannot use non-production NEXT_PUBLIC_SUPABASE_URL host {host}"
            )


def resolve_public_build_env(
    spec: VercelAppSpec,
    deploy_target: str,
    raw_public_env_json: str,
    deployable: bool,
) -> dict[str, str]:
    if deploy_target not in ("preview", "production"):
        raise ValueError(f"deploy_target must be 'preview' or 'production' (got {deploy_target!r})")
    resolved = dict(spec.default_public_env[deploy_target])
    resolved.update(parse_public_env_json(raw_public_env_json, spec.name))
    assert_non_production_supabase(deploy_target, resolved)

    # Optional GA4 Measurement ID: production-only, validated against /^G-[A-Z0-9]{6,20}$/,
    # and strictly refused / never injected on preview/beta builds.
    if "NEXT_PUBLIC_GA_MEASUREMENT_ID" in resolved:
        ga_id = resolved["NEXT_PUBLIC_GA_MEASUREMENT_ID"].strip()
        if not ga_id:
            del resolved["NEXT_PUBLIC_GA_MEASUREMENT_ID"]
        elif deploy_target != "production":
            raise ValueError(
                "NEXT_PUBLIC_GA_MEASUREMENT_ID is production-only and must never be injected on preview/beta builds"
            )
        elif not GA_MEASUREMENT_ID_RE.match(ga_id):
            raise ValueError(
                f"Invalid NEXT_PUBLIC_GA_MEASUREMENT_ID {ga_id!r}; expected /^G-[A-Z0-9]{{6,20}}$/"
            )
        else:
            resolved["NEXT_PUBLIC_GA_MEASUREMENT_ID"] = ga_id

    missing = [key for key in spec.required_public_vars if not resolved.get(key, "").strip()]
    if missing:
        if deployable:
            raise ValueError(
                f"Missing required public build env for {spec.name} ({deploy_target}): {', '.join(missing)}. "
                "Populate VERCEL_PUBLIC_ENV_BETA_JSON / VERCEL_PUBLIC_ENV_PROD_JSON."
            )
        for key in missing:
            if key in BUILD_ONLY_PLACEHOLDERS:
                resolved[key] = BUILD_ONLY_PLACEHOLDERS[key]
            else:
                raise ValueError(f"Missing required public build env for {spec.name} ({deploy_target}): {key}")

    assert_non_production_supabase(deploy_target, resolved)
    return dict(sorted(resolved.items()))


def _target_aliases_for(spec: VercelAppSpec, deploy_target: str) -> tuple[str, ...]:
    if deploy_target == "production":
        return (spec.prod_domain,)
    return spec.beta_aliases


def _write_github_output(output_path: Path | None, values: Mapping[str, str]) -> None:
    if output_path is None:
        return
    lines: list[str] = []
    for key, value in values.items():
        if "\n" in value or "\r" in value:
            raise ValueError(f"GitHub output {key} contains newline")
        lines.append(f"{key}={value}\n")
    with output_path.open("a", encoding="utf-8") as fh:
        fh.writelines(lines)


def _write_github_env(env_path: Path | None, values: Mapping[str, str]) -> None:
    if env_path is None:
        return
    lines: list[str] = []
    for key, value in values.items():
        if "\n" in value or "\r" in value:
            raise ValueError(f"GitHub env {key} contains newline")
        lines.append(f"{key}={value}\n")
    with env_path.open("a", encoding="utf-8") as fh:
        fh.writelines(lines)


def _is_forbidden_dotenv_entry(name: str, is_regular_file: bool, rel_parts: Sequence[str]) -> bool:
    """Reject dotenv entries except non-symlink regular example templates inside .vercel/output/."""
    if not name.startswith(".env"):
        return False
    if not is_regular_file or name not in ALLOWED_DOTENV_TEMPLATE_NAMES:
        return True
    return len(rel_parts) < 2 or rel_parts[0] != "output"


def _assert_no_env_files(vercel_dir: Path) -> None:
    for entry in vercel_dir.rglob(".env*"):
        rel_parts = entry.relative_to(vercel_dir).parts
        is_regular = (not entry.is_symlink()) and entry.is_file()
        if _is_forbidden_dotenv_entry(entry.name, is_regular_file=is_regular, rel_parts=rel_parts):
            raise ValueError(f"Refusing unexpected dotenv file inside prebuilt artifact: {entry.relative_to(vercel_dir)}")


def _clean_vercel_dir(vercel_dir: Path) -> None:
    if vercel_dir.exists() or vercel_dir.is_symlink():
        if vercel_dir.is_symlink() or vercel_dir.is_file():
            vercel_dir.unlink()
        else:
            shutil.rmtree(vercel_dir)
    vercel_dir.mkdir(parents=True, exist_ok=True)


def cmd_plan(args: argparse.Namespace) -> int:
    build_only = parse_bool(args.build_only)
    force = parse_bool(args.force)
    ref_name = args.ref_name.strip()
    if not build_only and ref_name not in DEPLOYABLE_BRANCHES:
        raise ValueError(
            f"Refusing deployable run on branch {ref_name!r}; allowed branches: {sorted(DEPLOYABLE_BRANCHES)}"
        )

    deploy_target = "production" if ref_name == "main" else "preview"
    environment_name = "vercel-production" if ref_name == "main" else "vercel-beta"
    deployable = (not build_only) and (ref_name in DEPLOYABLE_BRANCHES)
    candidates = parse_app_selection(args.apps)

    repo_root = Path(args.repo_root).resolve()
    if not force:
        changed = resolve_changed_paths(repo_root, args.before or "", args.sha)
        if changed is None:
            print(
                "::warning::Could not resolve git diff base commit; failing open to all selected Vercel apps.",
                file=sys.stderr,
            )
            selected = candidates
        else:
            selected = match_changed_apps(changed, candidates)
    else:
        selected = candidates

    matrix = {
        "include": [
            {
                "app": spec.name,
                "root_directory": spec.root_directory,
                "project_id": spec.project_id,
                "target_domain": spec.prod_domain if deploy_target == "production" else spec.beta_domain,
                "target_aliases": " ".join(_target_aliases_for(spec, deploy_target)),
                "smoke_mode": spec.smoke_mode,
            }
            for spec in selected
        ]
    }
    outputs = {
        "matrix": json.dumps(matrix, separators=(",", ":")),
        "has_targets": "true" if selected else "false",
        "deploy_target": deploy_target,
        "environment_name": environment_name,
        "deployable": "true" if deployable else "false",
    }
    _write_github_output(Path(args.github_output) if args.github_output else None, outputs)
    print(json.dumps({"deploy_target": deploy_target, "deployable": deployable, "apps": [s.name for s in selected]}))
    return 0


def cmd_prepare_build(args: argparse.Namespace) -> int:
    if args.app not in APPS:
        raise ValueError(f"unknown Vercel app: {args.app!r}")
    spec = APPS[args.app]
    build_only = parse_bool(args.build_only)
    ref_name = args.ref_name.strip()
    sha = args.sha.strip()
    if not SHA_RE.match(sha):
        raise ValueError(f"invalid commit SHA: {sha!r}")

    deployable = (not build_only) and (ref_name in DEPLOYABLE_BRANCHES)
    if not build_only and ref_name not in DEPLOYABLE_BRANCHES:
        raise ValueError(
            f"Refusing deployable prepare-build on branch {ref_name!r}; allowed: {sorted(DEPLOYABLE_BRANCHES)}"
        )
    expected_target = "production" if ref_name == "main" else "preview"
    if deployable and args.deploy_target != expected_target:
        raise ValueError(f"deploy_target {args.deploy_target!r} does not match ref {ref_name!r}")

    raw_public_json = (
        args.public_env_json
        if args.public_env_json is not None
        else os.environ.get("VERCEL_PUBLIC_ENV_JSON", "")
    )
    public_env = resolve_public_build_env(spec, args.deploy_target, raw_public_json, deployable=deployable)
    deployment_id = make_deployment_id(spec.name, args.run_id, args.run_attempt, sha)
    target_domain = spec.prod_domain if args.deploy_target == "production" else spec.beta_domain
    target_aliases = _target_aliases_for(spec, args.deploy_target)

    repo_root = Path(args.repo_root).resolve()
    vercel_dir = repo_root / ".vercel"
    _clean_vercel_dir(vercel_dir)

    (vercel_dir / "project.json").write_text(
        json.dumps(build_synthetic_project_json(spec), indent=2) + "\n",
        encoding="utf-8",
    )
    metadata = {
        "schema_version": 1,
        "app": spec.name,
        "project_id": spec.project_id,
        "org_id": spec.org_id,
        "root_directory": spec.root_directory,
        "sha": sha,
        "ref_name": ref_name,
        "deploy_target": args.deploy_target,
        "build_only": build_only,
        "deployable": deployable,
        "deployment_id": deployment_id,
        "target_domain": target_domain,
        "target_aliases": list(target_aliases),
        "smoke_mode": spec.smoke_mode,
        "public_env_keys": sorted(public_env.keys()),
    }
    (vercel_dir / "prebuilt-metadata.json").write_text(
        json.dumps(metadata, indent=2) + "\n",
        encoding="utf-8",
    )

    env_export = {
        "VERCEL_ENV": args.deploy_target,
        "VERCEL_ORG_ID": spec.org_id,
        "VERCEL_PROJECT_ID": spec.project_id,
        "NEXT_DEPLOYMENT_ID": deployment_id,
        **public_env,
    }
    _write_github_env(Path(args.github_env) if args.github_env else None, env_export)
    _write_github_output(
        Path(args.github_output) if args.github_output else None,
        {
            "deployment_id": deployment_id,
            "target_domain": target_domain,
            "target_aliases": " ".join(target_aliases),
            "deployable": "true" if deployable else "false",
        },
    )
    print(
        json.dumps(
            {
                "app": spec.name,
                "deploy_target": args.deploy_target,
                "deployable": deployable,
                "deployment_id": deployment_id,
                "public_env_keys": sorted(public_env.keys()),
            }
        )
    )
    return 0


def cmd_verify_artifact(args: argparse.Namespace) -> int:
    if args.app not in APPS:
        raise ValueError(f"unknown Vercel app: {args.app!r}")
    spec = APPS[args.app]
    repo_root = Path(args.repo_root).resolve()
    vercel_dir = repo_root / ".vercel"
    for rel in ("project.json", "prebuilt-metadata.json", "output/config.json"):
        if not (vercel_dir / rel).is_file():
            raise ValueError(f"Missing expected prebuilt artifact file: .vercel/{rel}")
    _assert_no_env_files(vercel_dir)

    metadata = json.loads((vercel_dir / "prebuilt-metadata.json").read_text(encoding="utf-8"))
    if not isinstance(metadata, dict) or metadata.get("app") != spec.name or metadata.get("project_id") != spec.project_id:
        raise ValueError("prebuilt-metadata.json app/project_id mismatch")

    if args.archive:
        archive_path = Path(args.archive).resolve()
        archive_path.parent.mkdir(parents=True, exist_ok=True)
        with tarfile.open(archive_path, "w:gz") as tar:
            for rel in (".vercel/project.json", ".vercel/prebuilt-metadata.json", ".vercel/output"):
                tar.add(repo_root / rel, arcname=rel, recursive=True)
    print(f"verified prebuilt output for {spec.name}")
    return 0


def _assert_inside_vercel(target: Path, vercel_root: Path, description: str) -> None:
    if target != vercel_root and vercel_root not in target.parents:
        raise ValueError(f"{description} escapes .vercel/: {target}")


def _assert_no_symlink_ancestors(rel_path: str, seen_symlinks: set[str], original_name: str) -> None:
    parts = rel_path.split("/")
    for idx in range(1, len(parts)):
        prefix = "/".join(parts[:idx])
        if prefix in seen_symlinks:
            raise ValueError(f"Tar entry traverses prior symlink {prefix!r}: {original_name!r}")


def _verify_extracted_vercel_tree(vercel_root: Path) -> None:
    resolved_vercel = vercel_root.resolve()
    for root, dirs, files in os.walk(vercel_root, topdown=True, followlinks=False):
        root_path = Path(root)
        _assert_inside_vercel(root_path.resolve(), resolved_vercel, "Extracted directory")
        rel_root = root_path.relative_to(vercel_root)
        rel_root_parts = () if rel_root == Path(".") else rel_root.parts
        dir_names = set(dirs)
        for entry in (*dirs, *files):
            entry_path = root_path / entry
            if entry.startswith(".env"):
                rel_parts = (*rel_root_parts, entry)
                is_regular = (entry not in dir_names) and (not entry_path.is_symlink()) and entry_path.is_file()
                if _is_forbidden_dotenv_entry(entry, is_regular_file=is_regular, rel_parts=rel_parts):
                    raise ValueError(f"Refusing unexpected dotenv file inside prebuilt artifact: {'/'.join(rel_parts)}")
            if entry_path.is_symlink():
                raw_target = os.readlink(entry_path)
                if os.path.isabs(raw_target):
                    raise ValueError(f"Refusing absolute symlink inside .vercel/: {entry_path}")
                resolved_target = (entry_path.parent / raw_target).resolve(strict=False)
                _assert_inside_vercel(resolved_target, resolved_vercel, f"Extracted symlink {entry_path}")


def _safe_extract_tar(archive_path: Path, repo_root: Path) -> None:
    resolved_root = repo_root.resolve()
    vercel_dir = resolved_root / ".vercel"
    _clean_vercel_dir(vercel_dir)
    vercel_root = vercel_dir.resolve()

    seen_symlinks: set[str] = set()
    rewritten_members: list[tarfile.TarInfo] = []
    with tarfile.open(archive_path, "r:gz") as tar:
        for member in tar.getmembers():
            raw_posix = member.name.replace("\\", "/")
            if raw_posix.startswith("/") or ".." in raw_posix.split("/"):
                raise ValueError(f"Refusing unsafe tar entry path: {member.name!r}")
            member_path = posixpath.normpath(_normalize_repo_path(raw_posix))
            if member_path.startswith("/") or member_path == ".." or member_path.startswith("../"):
                raise ValueError(f"Refusing tar entry outside .vercel/: {member.name!r}")
            if member_path != ".vercel" and not member_path.startswith(".vercel/"):
                raise ValueError(f"Refusing tar entry outside .vercel/: {member.name!r}")

            if member.isdev() or member.ischr() or member.isblk() or member.isfifo() or (member.mode & 0o6000):
                raise ValueError(f"Refusing special device/FIFO/setid tar entry: {member.name!r}")

            if member_path == ".vercel":
                if not member.isdir():
                    raise ValueError(f"Refusing non-directory .vercel root tar entry: {member.name!r}")
                continue

            rel_in_vercel = member_path[len(".vercel/"):]
            if not rel_in_vercel or rel_in_vercel == ".":
                continue
            rel_parts = rel_in_vercel.split("/")
            for idx, part in enumerate(rel_parts):
                part_is_regular = (idx == len(rel_parts) - 1) and member.isreg()
                if _is_forbidden_dotenv_entry(part, is_regular_file=part_is_regular, rel_parts=rel_parts[: idx + 1]):
                    raise ValueError(f"Refusing unexpected dotenv tar entry: {member.name!r}")
            _assert_no_symlink_ancestors(rel_in_vercel, seen_symlinks, member.name)

            dest = (vercel_root / rel_in_vercel).resolve(strict=False)
            _assert_inside_vercel(dest, vercel_root, f"Tar entry {member.name!r}")

            if member.issym():
                if not member.linkname or member.linkname.startswith("/") or "\\" in member.linkname:
                    raise ValueError(f"Refusing unsafe symlink target: {member.name!r} -> {member.linkname!r}")
                link_target = (dest.parent / member.linkname).resolve(strict=False)
                if link_target != vercel_root and vercel_root not in link_target.parents:
                    raise ValueError(f"Symlink escapes .vercel/: {member.name!r} -> {member.linkname!r}")
                seen_symlinks.add(rel_in_vercel)
            elif member.islnk():
                raw_link = member.linkname.replace("\\", "/")
                if raw_link.startswith("/") or ".." in raw_link.split("/"):
                    raise ValueError(f"Refusing unsafe hardlink target: {member.name!r} -> {member.linkname!r}")
                link_norm = posixpath.normpath(_normalize_repo_path(raw_link))
                if not link_norm.startswith(".vercel/"):
                    raise ValueError(f"Hardlink escapes .vercel/: {member.name!r} -> {member.linkname!r}")
                rel_target = link_norm[len(".vercel/"):]
                if rel_target in seen_symlinks:
                    raise ValueError(f"Refusing hardlink to symlink: {member.name!r} -> {member.linkname!r}")
                _assert_no_symlink_ancestors(rel_target, seen_symlinks, member.linkname)
                link_target = (vercel_root / rel_target).resolve(strict=False)
                if link_target == vercel_root or vercel_root not in link_target.parents:
                    raise ValueError(f"Hardlink escapes .vercel/: {member.name!r} -> {member.linkname!r}")
                cloned = copy.copy(member)
                cloned.name = rel_in_vercel
                cloned.linkname = rel_target
                rewritten_members.append(cloned)
                continue

            cloned = copy.copy(member)
            cloned.name = rel_in_vercel
            rewritten_members.append(cloned)

        if sys.version_info >= (3, 12):
            tar.extractall(path=vercel_root, members=rewritten_members, filter="data")
        else:
            tar.extractall(path=vercel_root, members=rewritten_members)

    _verify_extracted_vercel_tree(vercel_root)


def cmd_validate_deploy(args: argparse.Namespace) -> int:
    if args.app not in APPS:
        raise ValueError(f"unknown Vercel app: {args.app!r}")
    spec = APPS[args.app]
    ref_name = args.ref_name.strip()
    if ref_name not in DEPLOYABLE_BRANCHES:
        raise ValueError(f"Refusing deployment on branch {ref_name!r}; allowed: {sorted(DEPLOYABLE_BRANCHES)}")
    expected_target = "production" if ref_name == "main" else "preview"
    if args.deploy_target != expected_target:
        raise ValueError(f"deploy_target {args.deploy_target!r} mismatches ref {ref_name!r}")

    repo_root = Path(args.repo_root).resolve()
    if args.archive:
        _safe_extract_tar(Path(args.archive).resolve(), repo_root)

    vercel_dir = repo_root / ".vercel"
    if not vercel_dir.is_dir() or vercel_dir.is_symlink():
        raise ValueError("Missing or invalid .vercel directory")
    _verify_extracted_vercel_tree(vercel_dir)
    for rel in ("project.json", "prebuilt-metadata.json", "output/config.json"):
        candidate = vercel_dir / rel
        if candidate.is_symlink() or not candidate.is_file():
            raise ValueError(f"Missing or invalid required prebuilt file: .vercel/{rel}")

    project = json.loads((vercel_dir / "project.json").read_text(encoding="utf-8"))
    metadata = json.loads((vercel_dir / "prebuilt-metadata.json").read_text(encoding="utf-8"))
    if not isinstance(project, dict) or not isinstance(metadata, dict):
        raise ValueError("Artifact .vercel/project.json and prebuilt-metadata.json must be JSON objects")
    if project != build_synthetic_project_json(spec):
        raise ValueError("Artifact .vercel/project.json does not match expected synthetic project settings")
    if metadata.get("deployable") is not True or metadata.get("build_only") is not False:
        raise ValueError("Refusing to deploy artifact marked deployable=false or build_only!=false")

    expected_fields = {
        "app": spec.name,
        "project_id": spec.project_id,
        "org_id": spec.org_id,
        "sha": args.sha.strip(),
        "ref_name": ref_name,
        "deploy_target": expected_target,
    }
    for key, expected_value in expected_fields.items():
        if metadata.get(key) != expected_value:
            raise ValueError(f"Artifact metadata mismatch for {key}: {metadata.get(key)!r} != {expected_value!r}")

    target_domain = spec.prod_domain if expected_target == "production" else spec.beta_domain
    target_aliases = _target_aliases_for(spec, expected_target)
    _write_github_output(
        Path(args.github_output) if args.github_output else None,
        {
            "target_domain": target_domain,
            "target_aliases": " ".join(target_aliases),
            "smoke_mode": spec.smoke_mode,
            "is_prod": "true" if expected_target == "production" else "false",
        },
    )
    print(
        f"validated deployable artifact for {spec.name} -> {target_domain} "
        f"(aliases: {', '.join(target_aliases)}; target: {expected_target})"
    )
    return 0


def _fetch_vercel_deployment(deploy_host: str, org_id: str, token: str) -> dict[str, object]:
    url = f"https://api.vercel.com/v13/deployments/{deploy_host}?teamId={org_id}"
    req = Request(
        url,
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
            "User-Agent": "give-vercel-prebuilt/1.0",
        },
    )
    try:
        with urlopen(req, timeout=20) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except HTTPError as exc:
        raise ValueError(f"Vercel API HTTP {exc.code} while inspecting deployment {deploy_host}") from exc
    except URLError as exc:
        raise ValueError(f"Vercel API network error while inspecting deployment {deploy_host}: {exc}") from exc
    if not isinstance(payload, dict):
        raise ValueError(f"Unexpected Vercel API payload for {deploy_host}")
    return payload


def verify_vercel_deployment(
    spec: VercelAppSpec,
    deploy_url: str,
    deploy_target: str,
    token: str,
    *,
    timeout_seconds: float = 60.0,
    poll_interval_seconds: float = 3.0,
    fetcher: Callable[[str, str, str], dict[str, object]] = _fetch_vercel_deployment,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> dict[str, object]:
    if deploy_target not in ("preview", "production"):
        raise ValueError(f"deploy_target must be 'preview' or 'production' (got {deploy_target!r})")
    if not token.strip():
        raise ValueError("VERCEL_TOKEN is required to verify deployment status")
    match = DEPLOY_URL_RE.match(deploy_url.strip())
    if not match:
        raise ValueError(f"Invalid Vercel deployment URL: {deploy_url!r}")
    deploy_host = match.group(1)

    deadline = time.monotonic() + max(0.0, timeout_seconds)
    last_payload: dict[str, object] = {}
    while True:
        last_payload = fetcher(deploy_host, spec.org_id, token.strip())
        ready_state = last_payload.get("readyState") or last_payload.get("status")
        if ready_state in {"READY", "ERROR", "CANCELED"}:
            break
        if time.monotonic() >= deadline:
            break
        sleep_fn(poll_interval_seconds)

    ready_state = last_payload.get("readyState") or last_payload.get("status")
    if ready_state != "READY":
        raise ValueError(f"Expected Vercel deployment readyState='READY', got {ready_state!r} for {deploy_host}")

    source = last_payload.get("source")
    if source != "cli":
        raise ValueError(f"Expected Vercel deployment source='cli', got {source!r} for {deploy_host}")

    project_id = last_payload.get("projectId")
    if project_id != spec.project_id:
        raise ValueError(
            f"Vercel deployment projectId mismatch for {deploy_host}: {project_id!r} != {spec.project_id!r}"
        )

    return last_payload


def cmd_verify_deployment(args: argparse.Namespace) -> int:
    if args.app not in APPS:
        raise ValueError(f"unknown Vercel app: {args.app!r}")
    spec = APPS[args.app]
    token = os.environ.get("VERCEL_TOKEN", "").strip()
    payload = verify_vercel_deployment(
        spec,
        args.deploy_url,
        args.deploy_target,
        token,
        timeout_seconds=args.timeout_seconds,
        poll_interval_seconds=args.poll_interval_seconds,
    )
    print(
        json.dumps(
            {
                "id": payload.get("id"),
                "url": payload.get("url"),
                "readyState": payload.get("readyState") or payload.get("status"),
                "source": payload.get("source"),
                "projectId": payload.get("projectId"),
            }
        )
    )
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)

    p_plan = sub.add_parser("plan", help="Select changed/requested Vercel apps and target environment")
    p_plan.add_argument("--event-name", required=True)
    p_plan.add_argument("--ref-name", required=True)
    p_plan.add_argument("--sha", required=True)
    p_plan.add_argument("--before", default="")
    p_plan.add_argument("--apps", default="give")
    p_plan.add_argument("--force", default="false")
    p_plan.add_argument("--build-only", default="false")
    p_plan.add_argument("--repo-root", default=".")
    p_plan.add_argument("--github-output", default="")

    p_prep = sub.add_parser("prepare-build", help="Prepare zero-secret .vercel/project.json and public build env")
    p_prep.add_argument("--app", required=True)
    p_prep.add_argument("--ref-name", required=True)
    p_prep.add_argument("--sha", required=True)
    p_prep.add_argument("--run-id", required=True)
    p_prep.add_argument("--run-attempt", default="1")
    p_prep.add_argument("--deploy-target", required=True, choices=("preview", "production"))
    p_prep.add_argument("--build-only", default="false")
    p_prep.add_argument("--repo-root", default=".")
    p_prep.add_argument("--public-env-json", default=None)
    p_prep.add_argument("--github-env", default="")
    p_prep.add_argument("--github-output", default="")

    p_verify = sub.add_parser("verify-artifact", help="Verify .vercel/output and write prebuilt .tar.gz")
    p_verify.add_argument("--app", required=True)
    p_verify.add_argument("--repo-root", default=".")
    p_verify.add_argument("--archive", default="")

    p_validate = sub.add_parser("validate-deploy", help="Safely unpack and verify prebuilt artifact before deploy")
    p_validate.add_argument("--app", required=True)
    p_validate.add_argument("--ref-name", required=True)
    p_validate.add_argument("--sha", required=True)
    p_validate.add_argument("--deploy-target", required=True, choices=("preview", "production"))
    p_validate.add_argument("--repo-root", default=".")
    p_validate.add_argument("--archive", default="")
    p_validate.add_argument("--github-output", default="")

    p_verify_deploy = sub.add_parser(
        "verify-deployment",
        help="Verify deployed Vercel prebuilt URL has readyState==READY and source==cli",
    )
    p_verify_deploy.add_argument("--app", required=True)
    p_verify_deploy.add_argument("--deploy-url", required=True)
    p_verify_deploy.add_argument("--deploy-target", required=True, choices=("preview", "production"))
    p_verify_deploy.add_argument("--timeout-seconds", type=float, default=60.0)
    p_verify_deploy.add_argument("--poll-interval-seconds", type=float, default=3.0)

    return parser


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        if args.command == "plan":
            return cmd_plan(args)
        if args.command == "prepare-build":
            return cmd_prepare_build(args)
        if args.command == "verify-artifact":
            return cmd_verify_artifact(args)
        if args.command == "validate-deploy":
            return cmd_validate_deploy(args)
        if args.command == "verify-deployment":
            return cmd_verify_deployment(args)
    except ValueError as exc:
        print(f"::error::{exc}", file=sys.stderr)
        return 2
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
