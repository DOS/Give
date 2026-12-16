# Product Owner config: DOS/Give

Values for the `product-owner` and `task-claim` skills (the `cc-po` plugin)
in this repository. The keys and their defaults are in the plugin's
`skills/product-owner/config-schema.md`; check this file with
`node "<plugin>/skills/product-owner/check-config.mjs" docs/product-owner-config.md`.
Sessions read this file at run time and it carries JOY's authority, so a
change to it is a change to agent instructions: it goes through a reviewed PR.

## Owner and reporting

- owner_name: JOY
- owner_profile: the repository owner, a non-coder who does not code, run
  commands or read diffs. Agents own technical decisions and bring JOY only
  material product, business, legal, risk and Production decisions,
  explained in plain words, one at a time.
- report_language: Vietnamese with full diacritics, in plain words; explain
  a technical term in Vietnamese the first time it is used, and give every
  issue or PR number with its short name. Code, comments, commits, PRs,
  issues and messages to other agents stay in English.
- agent_account: every runtime posts as the JOY GitHub account, so
  Assignees stay empty.

## Board

The board runs Scrumban with a weekly timebox: work flows Backlog → Ready →
In progress → In review → Done, and the PO plans each one-week Sprint from
Ready. WIP limit: In progress per line never exceeds `sub_sessions_max`.

- project_url: https://github.com/orgs/DOS/projects/10 (Give Project)
- project_owner: DOS
- project_number: 10
- project_id: PVT_kwDOA388Vc4BpNyb
- product_line_field: PVTSSF_lADOA388Vc4BpNybzhn9P74 (options in Lines)
- priority_field: `PVTSSF_lADOA388Vc4BpNybzhn9P7M`; Urgent `6f65939b`, High
  `52b820d2`, Normal `3792e424`, Low `ffb60822`
- sprint_field: `PVTIF_lADOA388Vc4BpNybzhn9QBw`; Sprint, 7 days
- bot_owned_fields: none. Sessions set Status, Executor and Session ID by
  hand: In progress after the claim, In review when the PR is ready, Done
  per `done_definition`. The PO sets Backlog or Ready when it creates or
  refines an issue, and Ready again when a claim ends with `release:` or a
  `handoff:` to JOY. Board ids: Status `PVTSSF_lADOA388Vc4BpNybzhnqaOo`
  (Backlog `bfaa2d05`, Ready `c09bc7a5`, In progress `983c3209`, In review
  `fc628527`, Done `3823768f`); Executor `PVTSSF_lADOA388Vc4BpNybzhn9P9g`
  (Unassigned `55bc0446`, Codex `963e84f5`, Claude Code `7c115ebb`,
  Antigravity `acb594d3`, Cursor `16aae670`); Session ID
  `PVTF_lADOA388Vc4BpNybzhn9P-Y` (text); Size
  `PVTSSF_lADOA388Vc4BpNybzhn9P7Q` (XS `8b6d997d`, S `bc54940d`, M
  `848a208e`, L `cf65ea6d`, XL `53816a43`). Set Size on every Ready issue.

## Lines

Lines follow risk and ownership, not campaign type: give (charity) and back
(rewards) share most screens and code, while money handling needs its own
stricter review and legal track.

Two parallel POs work this repository (split 2026-11-14, updated by JOY on
2026-11-21 and 2026-11-22). Normally, Antigravity PO
(`Give Product Owner (Antigravity)`, profile `acc0`; formerly
`Campaigns Product Owner`, replacing paused Qwen Code sessions) runs Campaigns
and Claude Code PO (`Give Product Owner`) runs Money and Platform. Under JOY's
2026-11-22 instruction, while Claude Code PO is quota-limited, Antigravity PO
proactively covers all three lines (`line:campaigns`, `line:money`,
`line:platform`), including taking over Claude PO's unfinished `line:money` and
`line:platform` tasks and `DOS/DOS.Me` migrations. Parallel POs keep mutual
exclusion active via `po_labels` (`claude: po:claude, antigravity: po:agy`) so
both POs cooperate without duplicating tasks when Claude resumes: each PO
dispatches only issues carrying its own runtime label or none of these labels
(except when Antigravity explicitly takes over a quota-stalled issue with no
live Claude session under JOY's 2026-11-22 takeover instruction, in which case
it replaces `po:claude` with `po:agy` and posts a take-over `release:` of any
stalled Claude claim before re-claiming), adds its own label on dispatch, checks
the latest protocol comment for another session's claim before taking an issue,
and runs the acceptance gate only on its own PRs. Neither PO merges, accepts or
posts an acceptance on the other's PR. Both Antigravity PO and Claude Code PO
hold equal Production promotion authority (`promotion_po: any`, updated by JOY
on 2026-11-22) for `DOS/Give` `main` / `give.vn` and `DOS/DOS.Me` `main`; every
Production promotion still requires JOY's explicit popup approval on a concrete
step list plus rollback plan, and the promoting PO must confirm zero competing
open `main` promotion PRs before starting.

| Line                                                   | Label            | Product Line option id | PO session                                                                                              |
| ------------------------------------------------------ | ---------------- | ---------------------- | ------------------------------------------------------------------------------------------------------- |
| Campaigns                                              | `line:campaigns` | `ef952ffb`             | `Give Product Owner (Antigravity)` (profile `acc0`; formerly `Campaigns Product Owner`, replacing Qwen) |
| Money                                                  | `line:money`     | `2640fb7c`             | `Give Product Owner` (Claude Code; covered by `Give Product Owner (Antigravity)` while quota-limited)   |
| Platform (CI, release, auth, infra, DOS.Me migrations) | `line:platform`  | `9a434f49`             | none (covered by `Give Product Owner`, and by `Give Product Owner (Antigravity)` while quota-limited)   |

- Campaigns: organizer onboarding, campaign editor and review, discovery,
  campaign pages, updates, milestones, reward tiers and fulfillment status,
  moderation and reports.
- Money: contributions and pledges, receiving accounts, VietQR, statement
  import, PayOS/bank/crypto channels, reconciliation, ledger, refunds,
  disbursement transparency, platform fees.
- Platform: monorepo, CI, Vercel deploys, DOS.Me login, shared Supabase
  migrations in DOS/DOS.Me, observability.

## Issue fields

- issue_types: Task `IT_kwDOA388Vc4As2J7`, Bug `IT_kwDOA388Vc4As2J9`,
  Feature `IT_kwDOA388Vc4As2KA`
- org_priority_field: `IFSS_kgDOAOxu8w`; Urgent `IFSSO_kgDOAZ2tDA`, High
  `IFSSO_kgDOAZ2tDQ`, Medium `IFSSO_kgDOAZ2tDg`, Low `IFSSO_kgDOAZ2tDw`
- org_effort_field: `IFSS_kgDOAOxu9g`; High `IFSSO_kgDOAZ2tEA`, Medium
  `IFSSO_kgDOAZ2tEQ`, Low `IFSSO_kgDOAZ2tEg`
- issue_notes: none

## Rule documents

- agent_instructions: `AGENTS.md` (`QWEN.md` and `GEMINI.md` point to it). No
  local Docker or local Supabase for Give work (JOY, 2026-11-21; `Give#294` /
  `DOS/DOS.Me#1855`); Give pgTAP tests and migration replay run in GitHub CI
  on the `DOS/DOS.Me` PR.
- task_scope: none
- tracking_doc: none
- review_rules: none
- domain_rules: `docs/Give-Technical-Design.md` for the product, money
  model and data design. All database DDL for the `give` schema lives in
  DOS/DOS.Me `supabase/migrations` and follows DOS.Me's `AGENTS.md`
  (migration ownership, review rounds, autonomous merge into its `dev`).
- roadmap_sources: `docs/Give-Technical-Design.md` section 7 (milestones
  M0 to M4) and section 9 (open questions)
- setup_guide: the cc-po plugin README
- decision_log: none

## Branches, environments and gates

- integration_branch: dev
- integration_merge: squash
- default_branch: main
- draft_pr_first: no
- production_branch: main
- production_merge: merge commit
- production_effect: a merge into `main` deploys Production: Vercel
  (project `give`, team `metados`) builds `main` and serves it at
  https://give.vn. It is a Production step (`promotion_po: any`, updated
  2026-11-22): either Antigravity PO (`Give Product Owner (Antigravity)`) or
  Claude Code PO (`Give Product Owner`) may run it, only after JOY's explicit
  popup approval on a concrete step list plus rollback plan, after confirming
  zero competing open `main` promotion PRs, and only once every DOS.Me
  migration the app code needs is on DOS.Me `main`. give.vn already served
  `main` before this was recorded; #224 (2026-11-17) is the first promotion
  run as a Production step.
- test_environment: Vercel preview deployments of the `give` project. The
  `dev` branch is served at https://beta.give.vn and each PR branch gets its
  own `give-git-<branch>-metados.vercel.app` preview, both behind Vercel
  login (seen on #224 and #225, 2026-11-17). Planned against the DOS
  Supabase beta project; not yet verified which Supabase project the
  previews use.

## Checks and review

- required_checks: `Lint` and `Build all apps` (GitHub Actions workflow
  `.github/workflows/ci.yml`, app id 15368).
- claim_gate: none
- external_review_app: none
- local_reviews: under D-041 (updated 2026-12-16): launch `claude-review`
  concurrently in parallel with the fresh-context subagent review (never
  sequential): normal/`standard` PRs run `claude-review --base origin/dev`
  (Sonnet) + fresh-context subagent (skip `codex review`); high-risk/`critical`
  and Money PRs add `codex review -c model_reasoning_effort=high --base origin/dev`
  (`gpt-6.3-astra`) + `claude-review --critical --base origin/dev` (Opus) in
  parallel with the fresh-context subagent (single pre-PR pass; no post-PR
  re-runs unless high-risk scope changes; fall back to dual fresh-context
  subagent review on quota exhaustion). Money changes also get an independent
  second review before merge.
- promotion_reviews: single pre-PR `codex review -c model_reasoning_effort=xhigh --base origin/main`
  (`gpt-6.3-astra`) + `claude-review --critical --base origin/main` (Opus) in
  parallel with fresh-context subagent review.
- agent_effort: high
- agent_model: sonnet (Antigravity: inherit on Gemini 4 Neon or Orchestrator (Neon))

## Claim lock and parallel POs

- po_labels: claude: po:claude, antigravity: po:agy
- promotion_po: any

## Sessions

- sub_sessions_normal: 3
- sub_sessions_max: 5
- check_in_minutes: 30
- gatekeeper_model: haiku
- gatekeeper_cron_minutes: 10 (Antigravity sidecar; 30 on Claude Desktop)
- gatekeeper_heartbeat_active_minutes: 180
- gatekeeper_heartbeat_idle_minutes: 720
- po_context_compact_tokens: 120000
- executors: Codex, "Claude Code", Antigravity, Cursor

## Owner instructions

- JOY (2026-10-29): "Làm liên tục đi"
- JOY (2026-10-31): "setup sao cho nó có scrumban đi, có time box á"
- JOY (2026-10-31), on PO lines: "Nếu như chia gặp vấn đề thì 1 PO thôi"
  (superseded 2026-11-14, below)
- JOY (2026-10-31), on branches: "DOS.Me lên main là lên prod mà. Chỉ là
  phải PR dev thôi. Hiện chưa có gì thì làm trên dev rồi PR main luôn nhỉ?"
- JOY (2026-11-11), on archiving: "Mấy cái lưu trữ các phiên xong rồi không
  cần hỏi tao". The PO archives finished sub-sessions without asking.
- JOY (2026-11-12): "Tao sắp migrate qua Mac nên xong các task hiện tại thì
  dừng và update docs, changelog cần thiết nhé". The line paused after
  #123 and #120; the next PO session starts from the board and
  `CHANGELOG.md`.
- JOY (2026-11-14), on Qwen Code sessions: "tao xài Qwen Code để làm thêm
  vì Acc này sắp hết limit"; "Qwen tự nghiệm thu"; "Coi như 2 PO làm cùng 1
  project đi. Việc của ai người đó nghiệm thu."; and, on the PO's proposal
  to split by line (Qwen: Campaigns; Claude Code: Money and Platform):
  "Chia như vậy". A `PO acceptance:` comment counts only from the PO that
  owns the PR's line. (Campaigns runtime superseded 2026-11-21; line-only
  acceptance widened to the PR-owning PO via `po_labels` during the 2026-11-22
  Claude quota takeover, below.)
- JOY (2026-11-16), on empty-site discovery links: "Giữ nguyeyen" — with no
  live campaign, keep the header, "Hai cách" and footer "Khám phá" links to
  `/campaigns` (its empty state) as they are.
- JOY (2026-11-21), on Antigravity PO setup: "Mày làm PO của Give nhé. Dùng
  CC-PO plugin bản mới nhất để setup. Lưu ý là bên Claude cũng có PO nên hạn
  chế làm trùng task nhé".
- JOY (2026-11-21), via PO setup choice: Antigravity
  (`Campaigns Product Owner`, profile `acc0`) takes over `line:campaigns`
  (replacing paused Qwen Code sessions), enables `po:agy` / `po:claude`
  anti-duplication labels (`promotion_po: claude` retains exclusive Production
  `main` / `give.vn` ownership for Claude Code `Give Product Owner`), and
  picks up unclaimed `DOS/DOS.Me` DB prerequisites `#261`–`#264` for
  `DOS/DOS.Me` `dev` migrations/PRs only to unblock `#250`–`#253`
  (`DOS/DOS.Me` `main` / Production promotions remain strictly exclusive to
  `Give Product Owner` (Claude Code) with JOY's approval). (Production
  exclusivity, single-line limit, and `DOS/DOS.Me` dev-only migration scope
  superseded 2026-11-22, below.)
- JOY (2026-11-21), on local databases (`Give#294` / `DOS/DOS.Me#1855`): no
  local Docker or local Supabase for Give work; run Give pgTAP tests and
  migration replay in GitHub CI on `DOS/DOS.Me`.
- JOY (2026-11-22), via PO `ask_question` popup on `promotion_po`: approved
  changing `promotion_po` from `claude` to `any` so Antigravity PO and Claude
  Code PO hold equal Production promotion authority (`DOS/Give` `main` /
  `give.vn` and `DOS/DOS.Me` `main`), always requiring JOY's popup approval on
  a concrete step list plus rollback plan and zero competing open `main`
  promotion PRs before starting.
- JOY (2026-11-22), in PO chat on Claude PO quota takeover: "PO claude hết
  limit rồi nên mày chủ động nhé. Takover các task đang dở của nó luôn."
  Antigravity PO (`Give Product Owner (Antigravity)`, profile `acc0`)
  proactively covers all three lines (`line:campaigns`, `line:money`,
  `line:platform`) and takes over Claude PO's unfinished `line:money` and
  `line:platform` tasks while Claude is out of quota, keeping
  `po_labels: claude: po:claude, antigravity: po:agy` active so both POs
  cooperate without duplicating tasks when Claude resumes.

Screenshot branches (`assets/pr-<n>-screenshots`): every commit on them adds
`apps/web/vercel.json` with `{"git":{"deploymentEnabled":false}}`, so Vercel
skips the failing preview build. Never delete or rewrite these branches; PR
images link to them.

The PO's check-in file and memory live on the machine, outside this
repository (`~/.claude/po-state/` and `~/.claude/projects/`). They are not
moved with the repository; GitHub (issues, PR comments, the board) is the
record a new machine starts from.

Notes: the board's WIP column limits are a GitHub UI setting the API cannot
set; the PO enforces the WIP limit above. `default_branch` is still `main`;
switch it to `dev` in the repository settings if PRs should target `dev` by
default.
