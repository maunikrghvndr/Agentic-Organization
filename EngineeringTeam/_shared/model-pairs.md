# Model pairs

Which model leads and which one does the routine work, per subscription. Rule: `rules-detail.md` → Model and effort.

Checked: 2026-12-16.

Owner, 2026-12-16: "if I start with fable they continue to do everything in fable even the samllest task" and "we need to set this pair dynamically through research and avaialble models to get the least cost per task".

Read this file at the first delegation of a session, not before. It is the one file in the library that names products. The rule names none, and the steps below work on a host this file has never heard of.

## The seats

- **Lead:** the model the session was started on. It plans, designs, reviews, tests, debugs and writes each brief. Its effort level is the user's setting.
- **Worker:** builds a phase from a finished brief, in its own context.
- **Search:** finds files and answers "where is X". It is the host's built-in search agent where there is one, otherwise the smallest current model of the session's provider. It never edits code.

## Choosing the pair

1. **List what is on offer.** Read the host's own list: the model picker, the model names its delegation tool accepts, or the provider login. A model named in this file that the host does not offer is skipped.
2. **The lead** is the session's model. It is never switched mid-session.
3. **Candidates** are the offered models that cost less than the lead and clear the floor below.
4. **Pick the lowest cost per finished task.** Use the best evidence there is, in this order: a measured cost per solved task from a board that ran the candidates on one harness; on a subscription, the model that draws from the larger or separate usage pool; the list price.
5. **No candidate clears the floor, or the host refuses the model:** there is no worker. The lead does the work and says so once.
6. **Say it once per session:** `Model pair: <lead> leads, <worker> builds, <search> searches (model-pairs.md, checked <date>)`. Where the tool keeps a per-machine memory, keep the line there: it is a fact about the machine, not about the repository.

Step 4 is not "lowest price". Real rows from the Aider polyglot board (225 coding tasks, cost of the whole run):

| Model, date of the run | Solved | Run cost | Cost per solved task |
|---|---|---|---|
| gpt-oss-120b (high), 2025-08-06 | 41.8% (94 tasks) | $0.74 | $0.0079 |
| DeepSeek-V3.2-Exp (Chat), 2025-10-03 | 70.2% (158 tasks) | $0.88 | $0.0055 |
| claude-3-5-haiku-20241022, 2024-12-21 | 28.0% (63 tasks) | $6.06 | $0.096 |
| gpt-5 (high), best on the board, 2025-08-23 | 88.0% (198 tasks) | $29.08 | $0.147 |

The run with the lowest bill (gpt-oss-120b) failed 131 of 225 tasks and still cost more per solved task than a model that failed 67. In a pair every failed task is paid for twice: once by the worker, once by the lead that does it again. These are old models. The rows show the pattern, not today's ranking.

## The floor

A model may be the worker only if one of these holds:

1. **The owner cleared it** (table below).
2. **Same provider, coding tier.** It is a current-generation model of the lead's provider that the provider itself describes for coding work, and it is not that provider's smallest model. This check needs no network.
3. **Evidence.** An independent board ran it and the lead on one harness, it scores no more than 20 points below the lead, and its cost per task is lower. `researcher` cites the rows, and the owner's yes adds the model to this file.

A model that is none of these is not a worker, however cheap.

The 20 points are a starting value, not something this library measured. On the board above, the model the owner calls "so bad" sits 46 points below the best one, and the cheap model that still solved more than two thirds sits 14 to 18 points below (its two settings). The owner can change the number.

**Never a worker**

| Model | Why |
|---|---|
| gpt-oss-120b | Owner, 2026-12-16: "I don't want example fable + gpt 120B because 120B gpt is so bad even though its the lowest". Aider polyglot: 41.8%, 46 points below the best model of its time. |

**Cleared by the owner**

| Model | Owner's words | Limits |
|---|---|---|
| DeepSeek's current Flash model | 2026-12-16: "fable + deepseek v4 flash latest" | Another provider: see below. No benchmark row for it was read when this was written. |

## Pairs checked on 2026-12-16

| Subscription, host | Lead | Worker | Search | List price per 1M tokens, in / out |
|---|---|---|---|---|
| Claude subscription, Claude Code | `fable` (Claude Fable 5.2), or `opus` (Claude Opus 5.5, the host's default) | `sonnet` (Claude Sonnet 5.5) | `haiku` (Claude Haiku 5.5), or the built-in Explore agent | Fable $8 / $40. Opus $4 / $20. Sonnet $2 / $10. Haiku $0.10 / $0.50 |
| ChatGPT subscription, Codex | `gpt-6.3-astra` | `gpt-6.2-sol` | `gpt-6-luna`, or the built-in `explorer` role | Astra $8 / $40. Sol $2 / $10. Luna $0.10 / $0.50 |
| Cursor | the strongest model on its list | the worker of the lead's provider from the rows above, if Cursor offers it | the built-in Explore subagent | not read |
| OpenCode | the session's `provider/model` | same provider: `anthropic/claude-sonnet-5-5` or `openai/gpt-6.2-sol`. Another provider: `deepseek/deepseek-flash` | the built-in `explore` agent | DeepSeek Flash $0.15 / $0.60 off-peak, double at peak hours |

Why these workers clear the floor (floor 2, the provider's own words):

- Sonnet 5.5: Anthropic describes it as the model for "everyday coding, agent, and enterprise work". Claude Code's docs say to use Sonnet for "lighter, well-scoped tasks" and that "Haiku is a good fit for subagents doing simple jobs".
- GPT-6.2-Sol: the model list shipped with Codex calls it the "Fast, go-to model for coding and everyday work". The same list calls GPT-6-Luna the "Fast and affordable model for easier tasks", which is why Luna searches and does not edit.
- The owner's examples match: "fable + sonnet or opus high + sonnet".

Two things to know:

- **Cursor.** Cursor's own Composer model draws from a separate pool of included usage on paid plans, so in plan terms it is likely the cheapest worker there. Nothing read for this file shows it clears the floor. `researcher` checks it under floor 3, or the owner clears it. Until then the row above applies.
- **DeepSeek.** The models.dev catalogue says the V4 Flash name is now an alias served by V4.1 Flash, so "v4 flash latest" is `deepseek-flash`. It also says the price doubles in peak hours (01:00 to 04:00 and 06:00 to 10:00 UTC on weekdays). DeepSeek's own page was not read.

## How each host starts a worker

| Host | How the lead puts a sub-task on another model | Needs a settings file? |
|---|---|---|
| Claude Code | The subagent tool takes a model for each call (`sonnet`, `haiku`). | No. |
| Codex | `spawn_agent` takes `model` and `reasoning_effort`. Built-in roles: `explorer` and `worker`. | No, when the tool shows a `model` argument. Otherwise a role file that sets `model`, in the `agents` folder of the Codex home. |
| OpenCode | The `subagent` tool takes an agent id, not a model. A subagent uses the model in its definition, otherwise the session's model. | Yes. A subagent definition with `model: provider/model` in `~/.config/opencode/agents/<name>.md`, or the built-in `general` or `explore` overridden by id in `~/.config/opencode/opencode.json`. Without it every subagent runs on the lead's model. |
| Cursor | A subagent definition has a `model` field: `inherit` (the default) or a model id. | Yes. From search summaries only; Cursor's forum has reports of subagents running on another model than the one set, so check the model shown in the usage view. |
| Any other host | Look for a model argument on the delegation tool, a model setting per agent, or a way to start a second session on another model. | If there is none of these, one model does everything. Say so once (`rules-detail.md` → Model and effort, the smallest edits). |

- Codex's own tool text tells the model to set `model` only when the user asks for a different one. The Model and effort rule is that request.
- In Claude Code, changing the model of the main session makes the next request re-read the whole history at full price, and the `opusplan` setting does that at every switch in or out of plan mode. This rule delegates instead and leaves the main session alone.
- **A settings file is user-level, outside the repository, and ask-first.** Show the owner the exact file and its content, and write it only on a yes; never in an unattended run. The definition holds a description, the model, and one instruction: follow the brief and the repository's `AGENTS.md`. It asks for no permission wider than the host's default. Nothing tool-specific is written into a project repository.

## A worker on another provider

A worker on a provider other than the session's sends repository code to that provider. It is used only in a repository whose constitution lists that provider on its provider line, and regulated or client-confidential code goes only to an entry marked for it in the owner's words (`rules-detail.md` → Rework loop, a different model reviews the work). No entry: a same-provider worker, or none.

## Keeping this file current

- Model lists and prices change every few weeks. A row is trusted for 60 days from `Checked:`. After that, or when the host offers a model this file does not name, `researcher` re-checks the row (the host's list, the provider's price page, one board) and proposes the edit.
- An edit to this file is ask-first and is never made in an unattended run. A model name is written here only when it was read on the provider's own list or page. A name from memory or from a search summary is marked as such.

## What was not checked

- The documentation sites of OpenAI, Cursor, OpenCode and DeepSeek, and the live benchmark boards, could not be opened from where this file was written. The Codex and OpenCode facts come from their public source repositories, the Cursor facts from search summaries, and DeepSeek's price from the models.dev catalogue, which cites DeepSeek's price page.
- Which plan tier includes which model. The host's own list answers that on the user's machine (step 1).
- No current-generation model here has a benchmark row read from a live board. The same-provider workers rest on floor 2, DeepSeek Flash on the owner's word.
- Whether a pair lowers the total cost once rework is counted: `EVALS.md` item 11, not run.

## Sources

- Claude Code: `code.claude.com/docs/en/` pages `sub-agents`, `model-config`, `prompt-caching`, `costs`, `best-practices` (read 2026-12-16).
- Codex: `github.com/openai/codex` at commit `5158940` (2026-12-16): `codex-rs/models-manager/models.json`, `codex-rs/core/src/tools/handlers/multi_agents_spec.rs`, `codex-rs/core/src/agent/role.rs`, `codex-rs/agent-roles/src/loader.rs`.
- OpenCode: `github.com/sst/opencode` at commit `9c41660` (2026-12-16): `services/site/src/docs/content/agents.mdx`, `models.mdx`, `tools.mdx`, `config.mdx`.
- Prices: `github.com/sst/models.dev` at commit `4502a17` (2026-12-16), provider folders `anthropic`, `openai`, `deepseek`. The Anthropic prices match Anthropic's own model table dated 2026-11-03.
- Aider polyglot board: `github.com/Aider-AI/aider`, file `aider/website/_data/polyglot_leaderboard.yml` (newest row 2025-10-03).
- Cursor: search summaries of `cursor.com/docs/subagents` and `cursor.com/docs/models-and-pricing` (2026-12-16); the pages themselves were not read.
