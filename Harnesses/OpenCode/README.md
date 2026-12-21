# Agentic Organization for OpenCode

This directory contains the versioned OpenCode harness. Each coding project still points its `AGENTS.md` at the Agentic Organization role library. OpenCode supplies the sessions, tools, permissions, and terminal controls.

## Get started on macOS

Use OpenCode **2.2.6**, Node **22 or later**, Git, and Worktrunk **0.85.1**. The GitHub commands also use the authenticated `gh` CLI.

Register your first project below if you have one, then run these commands from `Harnesses/OpenCode` in your clone:

```bash
npm ci --ignore-scripts --legacy-peer-deps
npm test
npm run setup -- install
```

The installer checks the candidate in a separate OpenCode profile, copies a versioned local plugin release into the user's OpenCode config directory, backs up the live files, and reloads OpenCode after promotion. It merges the harness into `opencode.jsonc` and leaves credentials and provider settings in the existing OpenCode configuration. Use `npm run setup -- rollback` to restore the last backup while the current config still matches the installed version.

To enable the Go policy, install with `npm run setup -- install --go` and start a fresh session. Build defaults to `opencode-go/kimi-k3.1-pro#high`, and Plan defaults to `opencode-go/kimi-k3.1-pro#max`. An explicit session model selection takes precedence. Keep **Use balance** off in your [OpenCode Go workspace](https://opencode.ai/docs/console/go#usage-beyond-limits) to prevent the provider itself from spending cash on usage beyond your allowance.

The published plugins are `@tarquinen/opencode-dcp@3.2.2` for manual context pruning and `opencode-subagents-control@0.1.0` for direct input into child sessions. The local server and TUI use OpenCode's V2 plugin API and communicate over plugin RPC.

If the active OpenCode profile already has the `code-harness` output hook, setup uses it for large shell output. Other profiles get the equivalent hook in the local plugin.

## Set up a real project

**1. Connect the project's `AGENTS.md`.** If the project needs an entry point, copy the library's [`AGENTS.md`](../../AGENTS.md) into the Git root. Point its role-library path to the absolute `EngineeringTeam/` directory in your clone. If the project already has instructions, keep them and add the approved library reference.

**2. Register the verification commands.** In this clone, open [`config/projects.json`](config/projects.json). Add the project's Git checkout under `repositories` and keep your other entries. Here is a complete example for a project whose approved checks are `npm test` and `npm run lint`:

```json
{
  "libraryChecks": [
    ["node", "--test", "Scripts/validate-release-audit.test.mjs", "Skills/*.test.mjs"]
  ],
  "repositories": {
    "/path/to/my-app": [
      ["npm", "test"],
      ["npm", "run", "lint"]
    ]
  }
}
```

Put the executable first and each argument in its own string. Use one array per command. Each check runs from the active worktree and the same registration applies across worktrees of that Git repo. Choose commands that can safely run on local changes.

The first install applies this registration. On an existing install, apply the updated registration from `Harnesses/OpenCode` using your existing installation flags:

```bash
npm run setup -- install
```

**3. Launch from the project.** Run this from the project's Git checkout using the absolute path to your harness clone:

```bash
cd /path/to/my-app
node /path/to/Agentic-Organization/Harnesses/OpenCode/setup.mjs start codex/my-task HEAD
```

`codex/my-task` is the new branch. `HEAD` uses the project's current commit as the base. Substitute your recorded base ref when the task already has one. Worktrunk opens OpenCode in the new checkout and connects to the running local service when one is available.

If your project needs dependencies or a dev server on checkout, use [`config/wt.example.toml`](config/wt.example.toml) as the basis for the project's `.config/wt.toml`. This is separate from the checks registered for `/verify`.

**4. Work and verify.** In the new OpenCode session, describe the task, then run `/verify` to execute your registered checks. Run `/review` with the working diff, applicable role, and acceptance criteria when the patch is ready for a fresh read-only review.

## Terminal workflow

| Command | Result |
|---|---|
| `/side [task]` | Fork from the current session or an earlier user prompt. A fork shares the same files, so use a separate worktree for edits that need isolation. |
| `/return` | Edit the latest finding and send it back to the fork's parent. |
| `/delegate [task]` | Start a fresh read-only search child using the current model pair’s Search seat. The subagent-controls plugin supplies direct steering in the child view. |
| `/review` | Choose a worktree patch, commit range, or PR and supply the review role and brief. OpenCode sends the frozen diff to a fresh read-only child using the current model pair’s strongest Lead. |
| `/work [brief]` | Run a Go worker in a fresh session with explicit permission to edit up to eight named, existing tracked files. The worker cannot run shell commands or start agents. |
| `/task-start <label>`, `/task-complete` | Start before the task prompts. After the parent and its children finish, run `/verify` and use `/task-complete` to save the cost receipt for that verified patch. Repeating completion returns the same receipt. |
| `/answer` | Answer the question lines in the last reply and send the answers together. |
| `/files`, `/diff`, `/github` | Inspect observed paths, the working diff, or the current GitHub PR's CI and review status. |
| `/verify` | Run the approved commands, save the log, and record the identity of the checked patch. A later patch change makes that result stale. |
| `/verify-auto on`, `/verify-auto off` | Enable or disable the optional idle hook for the current session. A plugin reload clears the toggle. |
| `/harness` | Show the task, branch, child sessions, and current verification evidence. The TUI also surfaces a compact status after inactivity. |
| `/dcp`, `/dcp-compress` | Inspect context usage and choose when to compress older material. |

Use OpenCode's native `/reload` to reload configuration. Reinstall the local release after editing plugin code in this checkout.

Without the opt-in Go profile, search and review use the current [`MODEL_PAIRS.md`](../../MODEL_PAIRS.md) row and the active provider route. When the row or model is unavailable, the child inherits the parent's model.

## OpenCode Go routing

| Work | Route |
|---|---|
| Everyday Build and orchestration | Kimi K3.1 Pro at High effort |
| Plan, architecture, difficult debugging, and critical decisions | Kimi K3.1 Pro at Max effort |
| Standard approved implementation with substantial changes | GLM-5.3 at Max effort |
| Routine approved implementation phase | DeepSeek V4.1 Flash at High effort |
| Routine review | DeepSeek V4.1 Flash at High effort, or Kimi at High when DeepSeek authored the current patch |
| Strong `/review` | Kimi at Max effort, or MiniMax M4 at XHigh when Kimi authored the current patch |
| Private search | DeepSeek V4.1 Flash at High effort on Go |

For difficult work in a Build session, select the Max variant in OpenCode's model picker.

The Go parent can call `org_delegate` to use the search, routine review or worker seats. It gets the isolated child's result and model route. Workers edit sequentially in the shared worktree. A worker error ends the phase for the parent to inspect. Review and search remain read-only. Start a new scoped child for follow-up work on these Go routes.

Free search requires explicit approval to send repository source to all four free models. Add `--free-search /absolute/path/to/registered/repo` to the Go install command to approve one repository. Setup binds the choice to that repository's Git common directory and filesystem identity. Add `--free-search-all` to opt in for every Git worktree used by this OpenCode installation. Projects outside the selected scope use Go-only search. Verification commands always require explicit registration.

The free chain tries DeepSeek Flash, Muse Ember, HY4 Flash, and SubQ Savant in that order, all at High effort. Free search can list and read files inside the worktree. It checks the exact model, route, tools, variant, and advertised zero prices. An unavailable or cooling-down route is skipped. A provider rate or free-capacity rejection cools down that candidate and advances to the next one, ending at Go DeepSeek if necessary. `/harness` shows the attempts and cooling status. The Go policy has no paid Console or other metered fallback routes.

The task receipt counts new activity during the task across its parent and descendants, including failed or interrupted children and observed retry decisions. It shows provider-reported Go allowance, reported cash charges where available, and separate list-price estimates. Missing usage from errors or unsupported providers is flagged as incomplete. See `/harness` for the latest completed task. Run `opencode api GET /api/experimental/usage/limits` to inspect the account's current Go allowance windows.

Verification logs and the last working config are private machine state under the user's OpenCode config directory. Successful checks describe the checked worktree, command exit codes, and timestamp. Use the project's own test and review criteria to decide whether the change is ready.
