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

The first install applies this registration. On an existing install, apply the updated registration from `Harnesses/OpenCode`:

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
| `/delegate [task]` | Create a fresh `org-readonly` child with only the selected brief. The subagent-controls plugin supplies direct steering in the child view. |
| `/review` | Choose a worktree patch, commit range, or PR. Supply the review role and brief, then send the frozen diff to a fresh native child session. |
| `/answer` | Answer the question lines in the last reply and send the answers together. |
| `/files`, `/diff`, `/github` | Inspect observed paths, the working diff, or the current GitHub PR's CI and review status. |
| `/verify` | Run the approved commands, save the log, and record the identity of the checked patch. A later patch change makes that result stale. |
| `/verify-auto on`, `/verify-auto off` | Enable or disable the optional idle hook for the current session. A plugin reload clears the toggle. |
| `/harness` | Show the task, branch, child sessions, and current verification evidence. The TUI also surfaces a compact status after inactivity. |
| `/dcp`, `/dcp-compress` | Inspect context usage and choose when to compress older material. |

Use OpenCode's native `/reload` to reload configuration. Reinstall the local release after editing plugin code in this checkout.

Verification logs and the last working config are private machine state under the user's OpenCode config directory. Successful checks describe the checked worktree, command exit codes, and timestamp. Use the project's own test and review criteria to decide whether the change is ready.
