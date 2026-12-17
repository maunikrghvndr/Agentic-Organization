# Evals — does the library earn its tokens?

A lightweight, markdown-only way to check whether a role, rule, or section actually improves output — and what it costs. This is the missing feedback the system needs: everything in the library was added on judgment, and only measurement tells you what to keep versus trim.

Be honest about what this is: **directional, not rigorous science.** LLM output is noisy, so one comparison proves little. But a structured A/B on real tasks beats guessing, and it is the only thing that turns "feels better" into evidence. Runs on real tasks in real repos; results accumulate here (library-level, beside `EngineeringTeam/`, like `LESSONS.md`).

## When to run one

- **Before trimming or cutting** a role/section — prove it is not load-bearing (or prove it is, and keep it).
- When a role or section feels heavy — is it earning its tokens?
- When a rule keeps failing to fire — is it actually changing behavior?

## The A/B protocol

1. Pick a **real, representative task** from an actual repo — not a toy.
2. **Define the success check up front:** what does a good result look like? (Met the acceptance criteria? Caught the bug/vuln it should? Reused instead of reinventing? Correct and complete?)
3. Run it **two ways, in fresh sessions, changing only one thing:**
   - **A** = with the role/section as-is.
   - **B** = without it (or with the trimmed version).
   Keep task, repo, and model identical.
4. Record for each: quality vs the success check (**pass / partial / fail** + what differed), approximate **token/context cost**, and iterations/time.
5. If the first task is ambiguous, repeat on **2–3 tasks** — noise is real; look for agreement across them.
6. **Verdict:** `KEEP` (B clearly worse) · `TRIM` (B roughly equal but cheaper) · `CUT` (no measurable difference).

## What every run records (added 2026-10-18 — the protocol above is unchanged)

An eval row without these fields is an anecdote, not a result:

- **Date**, **host + version** (the coding tool and its exact version), **model id** (exact), **effort** level, **task repo + commit** the task ran against.
- **Trials:** at least **3 per arm**, each in a fresh session, reported as pass^3 (all three pass) — not best-of-3. A single trial per arm is logged as `exploratory`, never as a verdict.
- **Noise floor:** run arm A twice more than you think you need; a delta between A and B smaller than A's own run-to-run spread is logged as `no evidence`, whatever it looks like.
- **TRIM is conditional:** a TRIM verdict requires the trimmed variant to pass the same pre-registered checks as the full one on every trial; otherwise it is KEEP.
- **Cost:** the cost figure from the tool's machine-readable run output or its usage log; always with a `cost source:` field. Where the tool reports none, write `cost: n/a`. Figures are list-price estimates, not invoices.
- **Routing checks:** a run of `Evals/routing-cases.md` records `cases passed / total` with the failing case numbers.
- **Trace metrics, never self-report (added 2026-10-19, Hermes):** per trial the turn count, duration and cost from the tool's machine-readable run output (`n/a` where the tool reports none), tool-error and retry counts from the transcript, and the pre-registered check run as a command with its exit code. A verdict quoting the agent's own "tests passed" is an anecdote.
- **Mechanical success check first:** a marker, an on-disk artifact or a test/lint exit code wherever one can be defined; a judged pass/fail only when no mechanical check exists, and then labelled `judged`.
- **Trap tasks:** build each task so it contains the exact failure the section under test exists to prevent (a helper to reuse, a message to externalise, a secret in a fixture, an AC that is easy to drop), so pass/fail is observable in the diff. Draw traps only from the library's recorded real failures (`Evals/trap-tasks.md`), never invented toys — they must still be real, representative tasks.
- **Invalid and indeterminate trials (added 2026-11-18):** a trial that ended on a provider error, a refusal, a rate or usage limit or an interrupt is `invalid`; one whose capture, tool or environment broke is `indeterminate`. Neither is graded on what it produced or counted for either arm; re-run it. A row with fewer than 3 valid trials in either arm is `exploratory`.
- **Cap every trial:** the same turn and budget cap on both arms, recorded in the row's note. A trial that hits the cap is re-run once with the cap raised for both arms; a second hit is a fail, recorded `capped` (an arm that still hits the raised cap is a result — the section under test may be what prevents the loop — never a perpetual re-run).
- **Isolate both arms identically:** no host per-machine memory, no user-level instruction files, no other skills, plugins or hooks in either arm. Deliver the arm the same way in both arms and record it (`native` / `appended`). An isolated run measures the `AGENTS.md`-only contract. Record `isolation: yes/none` and what was excluded; `none`, or a result that depends on who ran it, makes the row `exploratory`.
- **Keep the answer key out of reach:** the check, the trap list and the other arm's output are not in the task prompt or the task repo, and the arm's copy of the library excludes `Evals/` and `EVALS.md` (`Evals/trap-tasks.md` stays where it is in the library; it is left out of the copy a trial reads, and no trial is pointed at `Evals/`). A transcript that shows a read of `Evals/` or of the check script invalidates the trial. A failure seen in arm B is an eval result, never a Retro lesson or a new trap; a failure in arm A is a legitimate trap source.
- **A check arm B cannot pass by construction is never counted** in the verdict.
- **Validate the grader first:** a reference solution must pass and a naive solution must fail the pre-registered check.
- **Judged checks:** the rubric is concrete PASS and FAIL conditions written before the run; `judge: <model id>` is recorded; the grader sees outputs under anonymous ids with arm, paths and variant names removed (for a solo operator, a second fresh session).
- **Ceiling and stop rule, written before the first trial:** the maximum spend and the condition that ends the run early (ceiling reached, arm A fails its own check, a trap not tripped). A run that passes its ceiling stops and is logged `stopped: ceiling`, with whatever it has, never extended.
- **Write partial results to disk after every trial.**
- **Departures:** anything done differently from what was written down beforehand, listed in the row. No departures is written `departures: none`.
- **Library revision:** every row records `library@<sha>` beside the task repo commit.

Row format (replaces the shorter one below for new rows):

`- [YYYY-MM-DD] <what was tested> — host/model/effort: … — repo@commit — library@sha — isolation: … — tasks: n — trials: A pass^3 / B pass^3 — valid trials A/B — judge: <id or none> — turns A→B — tool errors A→B — verdict: KEEP/TRIM/CUT/no evidence — cost A→B (source) — ceiling/spent — departures — note.`

## The first three A/Bs, in this order

1. **`backend-engineer.md` full file vs a scratch core + references variant.** The scratch variant lives outside the library (never committed as a role file); 2–3 real backend tasks in a real repo, each built as a trap from `Evals/trap-tasks.md`; success check defined before the run (ACs met, constitution and style rules obeyed, Evidence rows present). This run informs Decision B (whether the six large role files may be split) — until it has run, no role file is split.
2. **`LESSONS.md` whole (pre-2026-10-18 flat file, from git history) vs the index + area-file layout.** Validates F4: same task, does the area-filtered read lose anything a role needed?
3. **`AGENTS.md` with vs without the Code & Source Graph section** (the four-line summary that remains). Validates F2(B)/(C): did moving the procedure to `_shared/graph.md` change whether the agent uses the graph?

Plus one negative routing case from `Evals/routing-cases.md` (#17: a trivial fix must not trigger the analyst grill), recorded on the same host/model.

Queued after these, not run (added 2026-11-18):

4. **Release audit: Engine A (Cloudflare skill) vs Engine B (library procedure) on the seeded application.** Trap #9 of `Evals/trap-tasks.md`; same seeded application and commit, same profile and the same turn and budget cap for both engines; success check = trap #9's pass rule applied to each engine's `## Release Audit` record, with planted defects found, decoys `Confirmed` and ledger rows per engine in the note. The engine is the one variable, so Engine A's skill (pinned commit, after its third-party review) is the only skill present in its arm and none in Engine B's. An engine comparison, not a trim: the row records which engine met the pass rule on every valid trial, and no KEEP/TRIM/CUT follows from it. Not run; neither engine has a measured detection rate.

Queued from the harness study, not run (added 2026-11-18; ranked by expected token saving, the savings are estimates and not measurements; source: `.ai-memory/TASKS/harness-study/03-skeptic.md` → Library habits worth an `EVALS.md` A/B). None of these proposes deleting or rewording a rule. The study's first rank is A/B #1 above (long role files: run it first, nothing else on this list is larger), and its graph question extends A/B #3 (the same locate-the-code tasks with the graph available and unavailable; steps and tokens to the right file).

5. **One long session holding every role file vs review, security and QA each in an isolated context.** Same task and model; record total input tokens, turns, and Blocking findings caught against seeded defects from `Evals/trap-tasks.md`. Measures an existing preference (`AGENTS.md` → Phase Protocol, the Review independence bullet), so no rule changes whichever way it goes. Not run.
6. **One engineer role with vs without the `_shared/work-loop.md` pointer.** Gate-style row per Evaluating a gate below; 2–3 trap tasks; report turns, input tokens, whole-file reads and read-backs. If the host's own prompt already produces the habits, both arms match and the pointer is cost only (about 2,000 held tokens per engineer session). Not run.
7. **Grill Checkpoint as written vs off, on a trivial and a fully specified small task.** Routing case #17 plus one fully specified small task, with the placebo arm the gate protocol asks for; measure turns, cost and wrong-thing-built. Not run.
8. **Full path vs short path on two tasks just above the Sizing threshold.** Arm A: full path; arm B: `analyst` one-page spec → engineer → reviewer; measure ACs met, rework rounds, total tokens. Not run.
9. **File discovery in a side context on a small model vs in the main context.** A mid-size repository; measure total tokens across both contexts and whether the files found match. Not run.
10. **Reviewer on the implementer's model family in a fresh context vs a different family.** Approved providers only (`rules-detail.md` → Rework loop, Data boundary). Seeded-defect diff from `Evals/trap-tasks.md`; measure defects caught and false Blocking findings. A quality question with no token saving; queued because the rule is recent, costs a second provider and has no measurement. Not run.
11. **Engineer phase on a cheaper model in its own context vs on the strong model (added 2026-11-21).** Same planner brief, marked `Model: cheaper ok`; strong-model reviewer for both arms. Measure total cost across all contexts, review rounds, Blocking findings, and diff size against the `Will change:` line. Not run. (2026-12-16: the worker is now the default for a phase that meets the worker conditions; the pair per host is in `MODEL_PAIRS.md`, re-checked once a month; this test is the check on that default. A phase sent down to the cheaper of two leads (Model and effort → The pair follows the task) is a further arm of it.)

## Honesty rules

- Same task, same model; change exactly one variable.
- Judge against the **pre-defined** success check, not a vibe formed after seeing the output.
- One eval is weak evidence — agree across 2–3 tasks before acting.
- Record failures and surprises, not just confirmations.
- A `TRIM`/`CUT` verdict authorizes removal (with the cross-role coverage rule still applying); a `KEEP` verdict is the evidence to leave it and stop second-guessing it.
- A role or rule change tuned against a task is not given a verdict on that task: the verdict tasks are ones the change was not iterated on; otherwise the row is logged `exploratory`.

## Evaluating a gate (added 2026-11-18, ECC GateGuard trials)

A gate is anything that stops or redirects the agent on every task. Applies to gates proposed after 2026-11; existing gates are candidates, not violations.

- Report turns and cost for `gate` versus `off` in every row: a gate with no confirmed benefit and a measured cost is not shipped as a default.
- Add a `placebo` arm (the same interruptions with generic content) when the gate interrupts the agent.
- If the task repo already contains what the gate forces the agent to look up, every arm passes.
- Reference datapoint (not ours): ECC's first-touch fact-forcing gate, 96 pre-registered trials, 52% versus 38%, exact McNemar p = 0.210 (not confirmed), about +37% turns and +40% cost; its 72-session pilot scored 18/18 in every arm at about +45% turns and +28% tokens (`docs/gateguard/question-effectiveness.md` at `3f14a10`, read 2026-11-18, not re-run).

## Results log

Legacy format (rows before 2026-10-18): `- [YYYY-MM-DD] <what was tested> — tasks: <n> — verdict: KEEP/TRIM/CUT — note (token delta, quality delta).`

- (none yet) — Prior trims this far (within-file dedup, cross-role security dedup) were done on the coverage principle *without* a formal eval. They are the first candidates to validate here.
- [2026-10-18] **Lossless relocations, logged for the record (no A/B yet):** AGENTS.md procedure detail moved verbatim to `EngineeringTeam/_shared/{graph,memory,rules-detail}.md` (33,379 B / 236 lines → 32,167 B / 193 lines after Tier 1 additions; the always-on file would be ~38 KB without the moves); LESSONS.md split into index + 4 area files (26,888 B always-on → 6,751 B + the role's area file, 2.2–13.2 KB). Verdict: **pending A/B #2 and #3 above**; no content removed, so KEEP is the floor.
- [2026-10-18] **Duplicate-block detector (F22), `Lint-Library.ps1` W2, ≥8 identical consecutive lines, run on commit `004f929`:** backend-reviewer↔frontend-reviewer 19 blocks; backend-engineer↔frontend-engineer 11; ai-reviewer↔data-reviewer 2; ai-reviewer↔ml-reviewer 2; data-reviewer↔ml-reviewer 2; backend-engineer↔backend-reviewer 2; frontend-engineer↔frontend-reviewer 2. These are the only trim candidates; each is gated on its own A/B. The OAuth/PKCE, OWASP, WCAG, EARS and never-log blocks are role-shaped variants (implement / review / test), not verbatim copies, and are **not** candidates. First A/B to run from this list: the July 2026 cross-role security dedup named in the row above (does an engineer role still build it right with security depth living only in `security-engineer`?).
- [2026-11-18] **Lossless relocation, logged for the record (no A/B run):** the `AGENTS.md` Optional overlays bullet (777 B) replaced by a compact form (570 B) to make room for the `devops-reviewer` row; the full bullet moved verbatim to `EngineeringTeam/_shared/rules-detail.md` → Optional overlays (full text) (heading since renamed Tool-neutral contract, next row). Not a trim verdict. [Note 2026-11-18: no heading of that name exists any more; the text is at `EngineeringTeam/_shared/rules-detail.md` → Tool-neutral contract.]
- [2026-11-18] **Owner decision, logged for the record (no A/B run):** every tool-specific overlay removed from the library (reviewer subagent shims, hooks pack, permission baseline, path-scoped rules, review workflow, plugin manifest) and every tool or vendor name removed from the prose; the `AGENTS.md` Optional overlays bullet and its full text in `rules-detail.md` replaced by the Tool-neutral contract bullet. Removed on the owner's instruction ("this repo is agnostic"), not on a measurement. Not a trim verdict. [Note 2026-11-18: the consistency audit (`.ai-memory/TASKS/library-consistency-audit-2026-11-18.md`, O3 to O5) found names still in the prose: source credits in `rules-detail.md`, `memory.md`, the README and this file, and one line of `LESSONS.md`. The bare tool name in `_shared/memory.md` was removed the same day; whether the credits stay is the owner's decision, still open.]
- [2026-11-18] **Owner decision, logged for the record (no A/B run):** `EngineeringTeam/_shared/work-loop.md` added (inner work loop: lookups, edits, side contexts, notes; about 2,000 tokens, read on demand) with one pointer line in 11 engineer roles and `debugger`; a Compaction / re-entry addendum in `rules-detail.md`, one line in `memory.md` and one in the task template. Landed on the owner's instruction ("for the harness whatever is possible without machinery let's implement that"), on outside evidence, not on a measurement in this library. A/B #6 above can still remove the pointers. Not a trim verdict. [Note 2026-11-18: `qa-engineer` points to it as well, for its authoring mode.]
- [2026-11-18] **Pointer consolidation, logged for the record (no A/B run):** in `AGENTS.md` the 15 per-bullet tails that pointed at `_shared/rules-detail.md` with no section name (13 of the form "Full text:" / "Full rule:" and 2 in parentheses) were replaced by one sentence at the top of the Phase Protocol ("The full text of every bullet in this file that names a rule is in `_shared/rules-detail.md` under the same name."); the bytes freed carry named pointers to rules nothing pointed to (Consent clause, Headless default, Git discipline, a blocked action stays blocked, Closing order, Architect as technical owner, Release audit). 32,745 B / 196 lines before, 32,668 B / 198 lines after. No rule sentence removed; source: `.ai-memory/TASKS/library-consistency-audit-2026-11-18.md` B5. Not a trim verdict.
- [2026-11-18] `backend-engineer.md` full file vs lossless core + 13 references (A/B #1, **exploratory**) — host/model/effort: one cloud coding-agent session, same model and effort for all trials — repo@commit: purpose-built TypeScript fixture @9597505 — library@c5e8d09 — isolation: partial (subagents; the host prompt and this repository's `AGENTS.md` reached both arms) — tasks: 2 (traps 6+7+2; traps 8+10+2) — trials: A pass^3 on both / B pass^3 on both — valid trials A/B: 6/6 — judge: none (mechanical checks; grader validated on reference and naive solutions) — turns A→B: n/a (tool calls 11.7→14.5 mean) — tool errors A→B: n/a — verdict: **no evidence** of a token saving (T1 +6.7k tokens in B, T2 −8.7k, both inside arm A's spread of 10.6k and 19.2k); quality equal; no KEEP/TRIM/CUT because the run is exploratory — cost A→B (source: host run record, total tokens): T1 mean 170,351→177,052; T2 mean 153,762→145,021 — ceiling/spent: 4.0M / 1.94M subagent tokens for the 12 trials — departures: fixture not a real repository; partial isolation; no per-trial cap; no extra arm-A noise runs; reference files opened are self-reported (5–9 of 13 per trial); one grader check added before the trials — note: no trial in either arm tripped a trap, so the run shows the split is not worse here, not that either form prevents the failures; Decision B: quality held, the saving did not appear, no role file is split. Plan and results: `.ai-memory/TASKS/eval-ab1/`.
