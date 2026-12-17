#!/usr/bin/env python3
"""Unit and contract tests for DOS/Give Vercel prebuilt CI offload and branch whitelist (#747)."""

from __future__ import annotations

import importlib.util
import io
import json
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
PREBUILT_SCRIPT = REPO_ROOT / "scripts/vercel_prebuilt.py"
PREBUILT_WORKFLOW = REPO_ROOT / ".github/workflows/deploy-vercel-prebuilt.yml"
VERCEL_JSON = REPO_ROOT / "apps/web/vercel.json"
NEXT_CONFIG = REPO_ROOT / "apps/web/next.config.ts"
TURBO_JSON = REPO_ROOT / "turbo.json"


def _load_prebuilt_module():
    spec = importlib.util.spec_from_file_location("vercel_prebuilt", PREBUILT_SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["vercel_prebuilt"] = module
    spec.loader.exec_module(module)
    return module


PREBUILT = _load_prebuilt_module()

WHITELISTED_GIT_BRANCHES = ("main", "dev")
BLOCKED_GIT_BRANCHES = (
    "feat/ci-vercel-prebuilt-747",
    "claude/vercel-skip-agent-branches-b8c162",
    "agy/8445-doctor-fix-budget",
    "antigravity/test-branch",
    "codex/8204-skip-backup-vercel",
    "cursor/fix-ui",
    "dependabot/npm_and_yarn/next-16.5.0",
    "fix/login",
    "feat/x",
    "dev/experimental",
    "main-backup",
    "assets/pr-700-screenshots",
)

EXPECTED_CRONS = [
    {"path": "/api/cron/activate", "schedule": "*/5 * * * *"},
    {"path": "/api/cron/finalize-ended", "schedule": "*/5 * * * *"},
    {"path": "/api/cron/reprocess-inbound", "schedule": "*/5 * * * *"},
    {"path": "/api/cron/remind-unexplained", "schedule": "0 2 * * *"},
    {"path": "/api/cron/lapse-pledges", "schedule": "0 * * * *"},
    {"path": "/api/cron/remind-pledges", "schedule": "30 * * * *"},
    {"path": "/api/cron/remind-closing", "schedule": "20 * * * *"},
    {"path": "/api/cron/send-outbox", "schedule": "* * * * *"},
    {"path": "/api/cron/purge-outbox", "schedule": "15 3 * * *"},
    {"path": "/api/cron/issue-plan-donations", "schedule": "10 * * * *"},
    {"path": "/api/cron/plan-notices", "schedule": "*/10 * * * *"},
    {"path": "/api/cron/reconcile-accounts", "schedule": "0 19 * * *"},
]


def _minimatch(pattern: str, branch: str) -> bool:
    regex = re.escape(pattern).replace(r"\*\*", ".*").replace(r"\*", "[^/]*")
    return re.fullmatch(regex, branch) is not None


def _vercel_deployment_enabled(rules: dict[str, bool], branch: str) -> bool:
    matches = [enabled for pattern, enabled in rules.items() if _minimatch(pattern, branch)]
    if not matches:
        return True
    return any(enabled is True for enabled in matches)


class VercelPrebuiltTests(unittest.TestCase):
    def test_vercel_json_enforces_branch_whitelist_and_preserves_all_12_crons(self) -> None:
        config = json.loads(VERCEL_JSON.read_text(encoding="utf-8"))
        self.assertEqual("https://openapi.vercel.sh/vercel.json", config.get("$schema"))
        self.assertEqual(["sin1"], config.get("regions"))
        rules = config["git"]["deploymentEnabled"]
        self.assertEqual({"**": False, "main": True, "dev": True}, rules)
        for branch in WHITELISTED_GIT_BRANCHES:
            self.assertTrue(_vercel_deployment_enabled(rules, branch), branch)
        for branch in BLOCKED_GIT_BRANCHES:
            self.assertFalse(_vercel_deployment_enabled(rules, branch), branch)
        self.assertEqual(EXPECTED_CRONS, config["crons"])

    def test_next_config_and_turbo_json_enforce_zero_secret_build_env(self) -> None:
        next_text = NEXT_CONFIG.read_text(encoding="utf-8")
        self.assertIn(
            "...(process.env.NEXT_DEPLOYMENT_ID ? { deploymentId: process.env.NEXT_DEPLOYMENT_ID } : {}),",
            next_text,
        )

        turbo = json.loads(TURBO_JSON.read_text(encoding="utf-8"))
        build_env = turbo["tasks"]["build"]["env"]
        self.assertEqual(
            [
                "NEXT_PUBLIC_SUPABASE_URL",
                "NEXT_PUBLIC_SUPABASE_ANON_KEY",
                "NEXT_PUBLIC_SITE_URL",
                "NEXT_PUBLIC_GA_MEASUREMENT_ID",
                "NEXT_DEPLOYMENT_ID",
                "VERCEL_ENV",
            ],
            build_env,
        )
        for forbidden_secret in (
            "SUPABASE_SERVICE_ROLE_KEY",
            "OIDC_ISSUER",
            "OIDC_CLIENT_ID",
            "OIDC_CLIENT_SECRET",
            "CRON_SECRET",
        ):
            self.assertNotIn(forbidden_secret, build_env)

    def test_give_app_spec_matches_project_and_alias_invariants(self) -> None:
        self.assertEqual(["give"], list(PREBUILT.APPS.keys()))
        spec = PREBUILT.APPS["give"]
        self.assertEqual("gv", spec.code)
        self.assertEqual("prj_lz4p7y7OymMFx3Wy6nZUTxeb2pjG", spec.project_id)
        self.assertEqual("team_HGatbNEe3A74tYFu2H8ESoAj", spec.org_id)
        self.assertEqual("apps/web", spec.root_directory)
        self.assertEqual("24.x", spec.node_version)
        self.assertEqual("beta.give.vn", spec.beta_domain)
        self.assertEqual(("beta.give.vn", "give-git-dev-metados.vercel.app"), spec.beta_aliases)
        self.assertEqual("give.vn", spec.prod_domain)
        self.assertEqual(
            ("NEXT_PUBLIC_SITE_URL", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"),
            spec.required_public_vars,
        )
        self.assertEqual(("NEXT_PUBLIC_GA_MEASUREMENT_ID",), spec.optional_public_vars)
        self.assertEqual(
            {
                "orgId": "team_HGatbNEe3A74tYFu2H8ESoAj",
                "projectId": "prj_lz4p7y7OymMFx3Wy6nZUTxeb2pjG",
                "settings": {
                    "framework": "nextjs",
                    "rootDirectory": "apps/web",
                    "installCommand": ":",
                    "buildCommand": None,
                    "outputDirectory": None,
                    "nodeVersion": "24.x",
                    "sourceFilesOutsideRootDirectory": True,
                },
            },
            PREBUILT.build_synthetic_project_json(spec),
        )

    def test_prebuilt_workflow_enforces_public_repo_and_zero_secret_dos_ci_split(self) -> None:
        raw = PREBUILT_WORKFLOW.read_text(encoding="utf-8")
        non_comment = "\n".join(
            line for line in raw.splitlines() if not line.lstrip().startswith("#")
        )
        self.assertNotIn("pull_request", non_comment)
        self.assertNotIn("pull_request_target", non_comment)
        self.assertIn("branches:\n      - dev\n      - main", non_comment)
        self.assertIn("workflow_dispatch:", non_comment)
        self.assertIn("default: 'give'", non_comment)
        self.assertIn(
            "build_only:\n        description: 'Build .vercel/output on dos-ci without deploying (dry-run)'\n        required: false\n        default: true",
            non_comment,
        )
        self.assertIn(
            "runs-on: ${{ (github.event_name == 'push' || github.event_name == 'workflow_dispatch') && vars.DOS_CI_LIGHT_RUNNER || 'ubuntu-24.04' }}",
            non_comment,
        )
        self.assertIn(
            "runs-on: ${{ (github.event_name == 'push' || github.event_name == 'workflow_dispatch') && vars.DOS_CI_RUNNER || 'ubuntu-24.04' }}",
            non_comment,
        )
        self.assertIn("vars.VERCEL_PREBUILT_BETA_ENABLED == 'true'", non_comment)
        self.assertIn("vars.VERCEL_PREBUILT_PROD_ENABLED == 'true'", non_comment)
        self.assertIn("environment: ${{ github.ref_name == 'main' && 'vercel-production' || 'vercel-beta' }}", non_comment)

        # Split workflow text at the deploy job and assert Stage 1 (plan + build) has zero secrets.
        stage1_text, stage2_text = non_comment.split("\n  deploy:\n", 1)
        self.assertNotRegex(stage1_text, r"\bsecrets\.")
        self.assertNotIn("VERCEL_TOKEN", stage1_text)
        self.assertNotRegex(stage1_text, r"(?m)^\s+environment:")
        self.assertIn("vercel@68.9.0", stage1_text)
        self.assertIn("vercel build --prod --yes --standalone", stage1_text)
        self.assertIn("vercel build --environment preview --yes --standalone", stage1_text)

        self.assertIn("runs-on: ubuntu-24.04", stage2_text)
        self.assertIn("actions/checkout@", stage2_text)
        self.assertIn("${{ secrets.VERCEL_TOKEN }}", stage2_text)
        self.assertIn("python3 scripts/vercel_prebuilt.py verify-deployment", stage2_text)
        self.assertIn('vercel alias set "${DEPLOY_URL#https://}" "${alias_domain}" --scope metados', stage2_text)

    def test_plan_filters_changed_apps_and_rejects_feature_branch_deploys(self) -> None:
        candidates = list(PREBUILT.APPS.values())
        self.assertEqual(
            ["give"],
            [s.name for s in PREBUILT.match_changed_apps(["apps/web/src/app/page.tsx"], candidates)],
        )
        for shared_file in ("pnpm-lock.yaml", "package.json", "turbo.json", ".nvmrc", ".gitattributes"):
            with self.subTest(shared_file=shared_file):
                self.assertEqual(
                    ["give"],
                    [s.name for s in PREBUILT.match_changed_apps([shared_file], candidates)],
                )
        self.assertEqual(
            [],
            [s.name for s in PREBUILT.match_changed_apps(["docs/Give-Technical-Design.md"], candidates)],
        )

        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            out_file = tmp_path / "gh.out"
            rc = PREBUILT.main([
                "plan",
                "--event-name", "workflow_dispatch",
                "--ref-name", "feat/ci-vercel-prebuilt-747",
                "--sha", "a" * 40,
                "--apps", "give",
                "--build-only", "false",
                "--github-output", str(out_file),
            ])
            self.assertEqual(2, rc)

            rc = PREBUILT.main([
                "plan",
                "--event-name", "workflow_dispatch",
                "--ref-name", "feat/ci-vercel-prebuilt-747",
                "--sha", "a" * 40,
                "--apps", "give",
                "--build-only", "true",
                "--force", "true",
                "--github-output", str(out_file),
            ])
            self.assertEqual(0, rc)
            outputs = dict(line.split("=", 1) for line in out_file.read_text(encoding="utf-8").splitlines())
            self.assertEqual("false", outputs["deployable"])
            self.assertEqual("preview", outputs["deploy_target"])
            matrix_items = json.loads(outputs["matrix"])["include"]
            self.assertEqual(["give"], [item["app"] for item in matrix_items])
            self.assertEqual("beta.give.vn give-git-dev-metados.vercel.app", matrix_items[0]["target_aliases"])

    def test_prepare_build_enforces_supabase_isolation_and_ga_measurement_id_rules(self) -> None:
        spec = PREBUILT.APPS["give"]
        for bad_json in (
            '{"SUPABASE_SERVICE_ROLE_KEY": "nope"}',
            '{"shared": {"VERCEL_TOKEN": "nope"}}',
            '{"give-typo": {"NEXT_PUBLIC_SITE_URL": "https://give.vn"}}',
            '{"shared": {"NEXT_PUBLIC_SUPABASE_ANON_KEY": "sb_secret_12345678"}}',
            '{"give": {"NEXT_PUBLIC_UNKNOWN_VAR": "1"}}',
        ):
            with self.subTest(bad_json=bad_json):
                with self.assertRaises(ValueError):
                    PREBUILT.parse_public_env_json(bad_json, spec.name)

        # Reject production Supabase URL on preview/beta.
        with self.assertRaises(ValueError):
            PREBUILT.resolve_public_build_env(
                spec,
                "preview",
                json.dumps({
                    "give": {
                        "NEXT_PUBLIC_SITE_URL": "https://give-git-dev-metados.vercel.app",
                        "NEXT_PUBLIC_SUPABASE_URL": "https://gulptwduchsjcsbndmua.supabase.co",
                        "NEXT_PUBLIC_SUPABASE_ANON_KEY": "anon-beta",
                    }
                }),
                deployable=True,
            )

        # Reject beta Supabase URL on production.
        with self.assertRaises(ValueError):
            PREBUILT.resolve_public_build_env(
                spec,
                "production",
                json.dumps({
                    "give": {
                        "NEXT_PUBLIC_SITE_URL": "https://give.vn",
                        "NEXT_PUBLIC_SUPABASE_URL": "https://oyajkbadsykigtfrpdpg.supabase.co",
                        "NEXT_PUBLIC_SUPABASE_ANON_KEY": "anon-prod",
                    }
                }),
                deployable=True,
            )

        # Reject NEXT_PUBLIC_GA_MEASUREMENT_ID on preview/beta builds.
        with self.assertRaises(ValueError):
            PREBUILT.resolve_public_build_env(
                spec,
                "preview",
                json.dumps({
                    "give": {
                        "NEXT_PUBLIC_SUPABASE_ANON_KEY": "anon-beta",
                        "NEXT_PUBLIC_GA_MEASUREMENT_ID": "G-ABC12345",
                    }
                }),
                deployable=True,
            )

        # Reject malformed NEXT_PUBLIC_GA_MEASUREMENT_ID on production.
        for bad_ga in ("UA-123456-1", "G-123", "G-lowercase123", "gtag-12345678"):
            with self.subTest(bad_ga=bad_ga):
                with self.assertRaises(ValueError):
                    PREBUILT.resolve_public_build_env(
                        spec,
                        "production",
                        json.dumps({
                            "give": {
                                "NEXT_PUBLIC_SUPABASE_ANON_KEY": "anon-prod",
                                "NEXT_PUBLIC_GA_MEASUREMENT_ID": bad_ga,
                            }
                        }),
                        deployable=True,
                    )

        # Accept valid production env with optional NEXT_PUBLIC_GA_MEASUREMENT_ID (both nested and flat JSON).
        prod_env = PREBUILT.resolve_public_build_env(
            spec,
            "production",
            json.dumps({
                "NEXT_PUBLIC_SITE_URL": "https://give.vn",
                "NEXT_PUBLIC_SUPABASE_URL": "https://gulptwduchsjcsbndmua.supabase.co",
                "NEXT_PUBLIC_SUPABASE_ANON_KEY": "anon-prod",
                "NEXT_PUBLIC_GA_MEASUREMENT_ID": "G-GIVEPROD01",
            }),
            deployable=True,
        )
        self.assertEqual("https://give.vn", prod_env["NEXT_PUBLIC_SITE_URL"])
        self.assertEqual("https://gulptwduchsjcsbndmua.supabase.co", prod_env["NEXT_PUBLIC_SUPABASE_URL"])
        self.assertEqual("G-GIVEPROD01", prod_env["NEXT_PUBLIC_GA_MEASUREMENT_ID"])

        # Preview dry-run resolves canonical OAuth site URL and beta Supabase URL without GA ID.
        dry_preview = PREBUILT.resolve_public_build_env(spec, "preview", "{}", deployable=False)
        self.assertEqual("https://give-git-dev-metados.vercel.app", dry_preview["NEXT_PUBLIC_SITE_URL"])
        self.assertEqual("https://oyajkbadsykigtfrpdpg.supabase.co", dry_preview["NEXT_PUBLIC_SUPABASE_URL"])
        self.assertEqual("build-only-placeholder-anon-key", dry_preview["NEXT_PUBLIC_SUPABASE_ANON_KEY"])
        self.assertNotIn("NEXT_PUBLIC_GA_MEASUREMENT_ID", dry_preview)

        dep_id = PREBUILT.make_deployment_id("give", "123456789012345678901234567890", "2", "abc1234" + "0" * 33)
        self.assertLessEqual(len(dep_id), 32)
        self.assertFalse(dep_id.startswith("dpl_"))
        self.assertRegex(dep_id, r"^gh-gv-[A-Za-z0-9_-]{1,26}$")

    def _make_tar_from_entries(self, path: Path, entries: list[tuple[tarfile.TarInfo, bytes | None]]) -> None:
        with tarfile.open(path, "w:gz") as tar:
            for info, data in entries:
                if data is not None:
                    info.size = len(data)
                    tar.addfile(info, io.BytesIO(data))
                else:
                    tar.addfile(info)

    def test_verify_and_validate_deploy_roundtrip_and_tamper_rejection(self) -> None:
        sha = "b" * 40
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            gh_env = root / "gh.env"
            gh_out = root / "gh.out"
            rc = PREBUILT.main([
                "prepare-build",
                "--app", "give",
                "--ref-name", "dev",
                "--sha", sha,
                "--run-id", "987654321",
                "--run-attempt", "1",
                "--deploy-target", "preview",
                "--build-only", "false",
                "--repo-root", str(root),
                "--public-env-json", '{"give": {"NEXT_PUBLIC_SUPABASE_ANON_KEY": "anon-beta-key"}}',
                "--github-env", str(gh_env),
                "--github-output", str(gh_out),
            ])
            self.assertEqual(0, rc)
            env_text = gh_env.read_text(encoding="utf-8")
            self.assertIn("VERCEL_ENV=preview\n", env_text)
            self.assertIn("NEXT_PUBLIC_SITE_URL=https://give-git-dev-metados.vercel.app\n", env_text)
            self.assertIn("NEXT_PUBLIC_SUPABASE_URL=https://oyajkbadsykigtfrpdpg.supabase.co\n", env_text)
            self.assertIn("NEXT_PUBLIC_SUPABASE_ANON_KEY=anon-beta-key\n", env_text)

            (root / ".vercel/output/static").mkdir(parents=True)
            (root / ".vercel/output/functions/index.func/apps/web").mkdir(parents=True)
            for tpl_name in (".env.example", ".env.sample", ".env.template"):
                (root / f".vercel/output/functions/index.func/apps/web/{tpl_name}").write_text(
                    "NEXT_PUBLIC_SITE_URL=http://localhost:3000\n",
                    encoding="utf-8",
                )
            (root / ".vercel/output/config.json").write_text('{"version":3}\n', encoding="utf-8")
            (root / ".vercel/output/static/config-link.json").symlink_to("../config.json")
            (root / ".vercel/output/static/vercel-root").symlink_to("../..")
            archive = root / "prebuilt-give.tar.gz"
            self.assertEqual(
                0,
                PREBUILT.main(["verify-artifact", "--app", "give", "--repo-root", str(root), "--archive", str(archive)]),
            )

            deploy_root = root / "stage2"
            deploy_root.mkdir()
            stage2_out = root / "stage2.out"
            self.assertEqual(
                0,
                PREBUILT.main([
                    "validate-deploy",
                    "--app", "give",
                    "--ref-name", "dev",
                    "--sha", sha,
                    "--deploy-target", "preview",
                    "--repo-root", str(deploy_root),
                    "--archive", str(archive),
                    "--github-output", str(stage2_out),
                ]),
            )
            stage2_outputs = stage2_out.read_text(encoding="utf-8")
            self.assertIn("target_domain=beta.give.vn\n", stage2_outputs)
            self.assertIn("target_aliases=beta.give.vn give-git-dev-metados.vercel.app\n", stage2_outputs)
            unpacked_link = deploy_root / ".vercel/output/static/config-link.json"
            self.assertTrue(unpacked_link.is_symlink())
            self.assertEqual('{"version":3}\n', unpacked_link.read_text(encoding="utf-8"))
            for tpl_name in (".env.example", ".env.sample", ".env.template"):
                self.assertTrue((deploy_root / f".vercel/output/functions/index.func/apps/web/{tpl_name}").is_file())

            # Reject mismatched SHA.
            self.assertEqual(
                2,
                PREBUILT.main([
                    "validate-deploy",
                    "--app", "give",
                    "--ref-name", "dev",
                    "--sha", "c" * 40,
                    "--deploy-target", "preview",
                    "--repo-root", str(deploy_root),
                ]),
            )

            # Reject build_only / deployable=false artifacts.
            build_only_root = root / "build_only"
            build_only_root.mkdir()
            self.assertEqual(
                0,
                PREBUILT.main([
                    "prepare-build",
                    "--app", "give",
                    "--ref-name", "dev",
                    "--sha", sha,
                    "--run-id", "987654321",
                    "--deploy-target", "preview",
                    "--build-only", "true",
                    "--repo-root", str(build_only_root),
                ]),
            )
            (build_only_root / ".vercel/output").mkdir(parents=True)
            (build_only_root / ".vercel/output/config.json").write_text('{"version":3}\n', encoding="utf-8")
            self.assertEqual(
                2,
                PREBUILT.main([
                    "validate-deploy",
                    "--app", "give",
                    "--ref-name", "dev",
                    "--sha", sha,
                    "--deploy-target", "preview",
                    "--repo-root", str(build_only_root),
                ]),
            )

            # Reject tampered .vercel/project.json.
            tampered_root = root / "tampered_proj"
            shutil.copytree(deploy_root, tampered_root, symlinks=True)
            proj_data = json.loads((tampered_root / ".vercel/project.json").read_text(encoding="utf-8"))
            proj_data["projectName"] = "give"
            (tampered_root / ".vercel/project.json").write_text(json.dumps(proj_data), encoding="utf-8")
            self.assertEqual(
                2,
                PREBUILT.main([
                    "validate-deploy",
                    "--app", "give",
                    "--ref-name", "dev",
                    "--sha", sha,
                    "--deploy-target", "preview",
                    "--repo-root", str(tampered_root),
                ]),
            )

            # Reject dotenv injection, templates outside output/, .env.example dirs/symlinks/hardlinks, traversal, and symlink/hardlink escapes.
            dotenv_tar = root / "dotenv.tar.gz"
            self._make_tar_from_entries(dotenv_tar, [(tarfile.TarInfo(".vercel/.env.production"), b"SECRET=leak\n")])

            output_dotenv_tar = root / "output_dotenv.tar.gz"
            self._make_tar_from_entries(output_dotenv_tar, [(tarfile.TarInfo(".vercel/output/.env.local"), b"SECRET=leak\n")])

            output_env_tar = root / "output_env.tar.gz"
            self._make_tar_from_entries(output_env_tar, [(tarfile.TarInfo(".vercel/output/.env"), b"SECRET=leak\n")])

            output_dev_tar = root / "output_dev.tar.gz"
            self._make_tar_from_entries(output_dev_tar, [(tarfile.TarInfo(".vercel/output/.env.development"), b"SECRET=leak\n")])

            root_example_tar = root / "root_example.tar.gz"
            self._make_tar_from_entries(root_example_tar, [(tarfile.TarInfo(".vercel/.env.example"), b"EXAMPLE=1\n")])

            other_sample_tar = root / "other_sample.tar.gz"
            self._make_tar_from_entries(other_sample_tar, [(tarfile.TarInfo(".vercel/other/.env.sample"), b"SAMPLE=1\n")])

            dir_example_info = tarfile.TarInfo(".vercel/output/.env.example")
            dir_example_info.type = tarfile.DIRTYPE
            dir_example_tar = root / "dir_example.tar.gz"
            self._make_tar_from_entries(dir_example_tar, [(dir_example_info, None)])

            implicit_dir_example_tar = root / "implicit_dir_example.tar.gz"
            self._make_tar_from_entries(
                implicit_dir_example_tar,
                [(tarfile.TarInfo(".vercel/output/.env.example/secret.txt"), b"SECRET=leak\n")],
            )

            sym_example_info = tarfile.TarInfo(".vercel/output/.env.example")
            sym_example_info.type = tarfile.SYMTYPE
            sym_example_info.linkname = "config.json"
            sym_example_tar = root / "sym_example.tar.gz"
            self._make_tar_from_entries(sym_example_tar, [(sym_example_info, None)])

            hard_example_info = tarfile.TarInfo(".vercel/output/.env.example")
            hard_example_info.type = tarfile.LNKTYPE
            hard_example_info.linkname = ".vercel/output/config.json"
            hard_example_tar = root / "hard_example.tar.gz"
            self._make_tar_from_entries(
                hard_example_tar,
                [(tarfile.TarInfo(".vercel/output/config.json"), b"{}\n"), (hard_example_info, None)],
            )

            traversal_tar = root / "traversal.tar.gz"
            self._make_tar_from_entries(traversal_tar, [(tarfile.TarInfo(".vercel/../evil.txt"), b"pwn\n")])

            sym_escape_dir = tarfile.TarInfo(".vercel/escape")
            sym_escape_dir.type = tarfile.SYMTYPE
            sym_escape_dir.linkname = ".."
            sym_overwrite = tarfile.TarInfo(".vercel/escape/package.json")
            sym_escape_tar = root / "sym_escape.tar.gz"
            self._make_tar_from_entries(sym_escape_tar, [(sym_escape_dir, None), (sym_overwrite, b"pwn\n")])

            root_sym = tarfile.TarInfo(".vercel")
            root_sym.type = tarfile.SYMTYPE
            root_sym.linkname = "."
            root_sym_tar = root / "root_sym.tar.gz"
            self._make_tar_from_entries(root_sym_tar, [(root_sym, None)])

            hard_escape = tarfile.TarInfo(".vercel/output/hard")
            hard_escape.type = tarfile.LNKTYPE
            hard_escape.linkname = "package.json"
            hard_escape_tar = root / "hard_escape.tar.gz"
            self._make_tar_from_entries(hard_escape_tar, [(hard_escape, None)])

            for idx, bad_tar in enumerate((
                dotenv_tar,
                output_dotenv_tar,
                output_env_tar,
                output_dev_tar,
                root_example_tar,
                other_sample_tar,
                dir_example_tar,
                implicit_dir_example_tar,
                sym_example_tar,
                hard_example_tar,
                traversal_tar,
                sym_escape_tar,
                root_sym_tar,
                hard_escape_tar,
            )):
                with self.subTest(bad_tar=bad_tar.name):
                    stage_bad = root / f"bad_stage2_{idx}"
                    stage_bad.mkdir(parents=True)
                    (stage_bad / "package.json").write_text("orig\n", encoding="utf-8")
                    self.assertEqual(
                        2,
                        PREBUILT.main([
                            "validate-deploy",
                            "--app", "give",
                            "--ref-name", "dev",
                            "--sha", sha,
                            "--deploy-target", "preview",
                            "--repo-root", str(stage_bad),
                            "--archive", str(bad_tar),
                        ]),
                    )
                    self.assertEqual("orig\n", (stage_bad / "package.json").read_text(encoding="utf-8"))

            for idx, (bad_rel, kind, sym_target) in enumerate((
                (".vercel/output/.env", "file", None),
                (".vercel/output/.env.local", "file", None),
                (".vercel/output/.env.production", "file", None),
                (".vercel/output/.env.development", "file", None),
                (".vercel/.env.example", "file", None),
                (".vercel/other/.env.template", "file", None),
                (".vercel/output/sub/.env.example", "dir", None),
                (".vercel/output/.env.example", "symlink", "../../outside_secret"),
                (".vercel/output/.env.example", "symlink", "sub"),
                (".vercel/output/.env.example", "symlink", "config.json"),
                (".vercel/output/.env.example", "symlink", "../.env.production"),
            )):
                with self.subTest(bad_tree_case=idx, bad_rel=bad_rel, kind=kind, sym_target=sym_target):
                    case_root = root / f"bad_tree_{idx}"
                    (case_root / ".vercel/output/sub").mkdir(parents=True)
                    (case_root / ".vercel/project.json").write_text(
                        json.dumps(PREBUILT.build_synthetic_project_json(PREBUILT.APPS["give"])),
                        encoding="utf-8",
                    )
                    (case_root / ".vercel/prebuilt-metadata.json").write_text(
                        json.dumps({
                            "app": "give",
                            "project_id": PREBUILT.APPS["give"].project_id,
                            "org_id": PREBUILT.ORG_ID,
                            "sha": sha,
                            "ref_name": "dev",
                            "deploy_target": "preview",
                            "deployable": True,
                            "build_only": False,
                        }),
                        encoding="utf-8",
                    )
                    (case_root / ".vercel/output/config.json").write_text('{"version":3}\n', encoding="utf-8")
                    target_path = case_root / bad_rel
                    target_path.parent.mkdir(parents=True, exist_ok=True)
                    if kind == "dir":
                        target_path.mkdir(parents=True, exist_ok=True)
                    elif kind == "symlink":
                        assert sym_target is not None
                        target_path.symlink_to(sym_target)
                    else:
                        target_path.write_text("SECRET=1\n", encoding="utf-8")
                    self.assertEqual(
                        2,
                        PREBUILT.main(["verify-artifact", "--app", "give", "--repo-root", str(case_root)]),
                    )
                    self.assertEqual(
                        2,
                        PREBUILT.main([
                            "validate-deploy",
                            "--app", "give",
                            "--ref-name", "dev",
                            "--sha", sha,
                            "--deploy-target", "preview",
                            "--repo-root", str(case_root),
                        ]),
                    )

    def test_verify_deployment_checks_ready_state_and_cli_source(self) -> None:
        spec = PREBUILT.APPS["give"]
        observations = [
            {"id": "dpl_1", "readyState": "BUILDING", "source": "cli", "projectId": spec.project_id},
            {"id": "dpl_1", "readyState": "READY", "source": "cli", "projectId": spec.project_id},
        ]
        calls: list[str] = []

        def fake_fetcher(host: str, org_id: str, token: str) -> dict[str, object]:
            calls.append(f"{host}:{org_id}:{token}")
            return observations[min(len(calls) - 1, len(observations) - 1)]

        payload = PREBUILT.verify_vercel_deployment(
            spec,
            "https://give-abc123-metados.vercel.app",
            "preview",
            "vcp_test_token",
            timeout_seconds=10.0,
            poll_interval_seconds=0.0,
            fetcher=fake_fetcher,
            sleep_fn=lambda _: None,
        )
        self.assertEqual("READY", payload["readyState"])
        self.assertEqual(2, len(calls))

        # Reject non-cli source or non-READY state.
        with self.assertRaises(ValueError):
            PREBUILT.verify_vercel_deployment(
                spec,
                "https://give-abc123-metados.vercel.app",
                "preview",
                "vcp_test_token",
                timeout_seconds=1.0,
                fetcher=lambda *_: {"id": "dpl_1", "readyState": "READY", "source": "git", "projectId": spec.project_id},
                sleep_fn=lambda _: None,
            )
        with self.assertRaises(ValueError):
            PREBUILT.verify_vercel_deployment(
                spec,
                "https://give-abc123-metados.vercel.app",
                "preview",
                "vcp_test_token",
                timeout_seconds=1.0,
                fetcher=lambda *_: {"id": "dpl_1", "readyState": "ERROR", "source": "cli", "projectId": spec.project_id},
                sleep_fn=lambda _: None,
            )


if __name__ == "__main__":
    unittest.main()
