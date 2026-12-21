# Agentic Organization

A software team for your coding agent: 24 roles that take a task from idea to release, under your own coding standards. Works with any coding agent that reads `AGENTS.md`, on Windows, macOS and Linux.

## Quick start

### OpenCode on macOS

Clone this library.

```bash
git clone https://github.com/maunikrghvndr/Agentic-Organization.git
cd Agentic-Organization
```

Follow the [OpenCode setup guide](Harnesses/OpenCode/README.md) to install the harness, register your project checks, and open a worktree.

### Other coding agents

1. Copy [`AGENTS.md`](AGENTS.md) into the root of your repository.
2. Open the repository in your coding agent and ask for what you want.
3. Say yes when the agent asks to fetch this library. That happens once per machine.

The agent picks the right role for each step and asks before anything risky.

## What to say

| You say | Who takes it |
|---|---|
| "I have an idea for…" / "let's spec this out" | `analyst`, then `architect` and `planner` if the work needs them |
| "Build / add / change…" | the engineer for that area (backend, frontend, DevOps, data, ML, AI) |
| "Why is this failing?" | `debugger` finds the cause, then the engineer fixes it |
| "Review this" | the reviewer for that area, in a fresh context |
| "Is this ready to ship?" | `qa-engineer`, then `security-engineer` |
| "What is the best way to do X?" | `researcher` |

You never have to name a role. The full list is the table in [`AGENTS.md`](AGENTS.md).

## What you can count on

- **Small changes stay small.** The agent says what it will and will not change before it starts, and a reviewer blocks anything you did not ask for.
- **Your standards are enforced.** Lint rules catch what a tool can check on every build; reviewers check the rest (explicit types, structured logging, no hardcoding).
- **Nothing is called done without proof.** Every check is recorded with its command and result.
- **The author does not review its own work.** Reviews run in a fresh context, on a different model family when one is available.
- **You stay in control.** The agent asks before adding a dependency, changing a schema, deleting anything or pushing, and it never merges.
- **It is observable.** Data is traceable end to end, system metrics (CPU, memory, GPU) are required, and only the main step transitions are logged so telemetry stays small. Every model call is traced; its inputs, output and reasoning are recorded only in stores you approve.
- **It explains itself plainly.** Reports use simple language, with examples and diagrams from your real application, never made-up data unless the real data is unavailable.
- **It remembers.** Project facts and progress are kept in `.ai-memory/` inside your repository.

## Optional

- **Skills:** the agent installs the reviewed third-party skills on the list by itself and uses each one when it applies (`node Skills/install-skills.mjs` does the same by hand). See [`Skills/README.md`](Skills/README.md).
- **Many repositories:** `pwsh Scripts/Sync-AgentsMd.ps1 -DryRun` previews copying `AGENTS.md` into every repository under one folder.

## More

Everything else (folder layout, the full workflow, release audit, unattended runs, maintaining the library) is in the [full guide](README/ORCHESTRATION_README.md).
