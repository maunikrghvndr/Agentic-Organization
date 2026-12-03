# Setup record — how things outside the code were set up

Steps only, never values. Only what this project or repository uses: one entry per thing it needs that was set up outside the committed files (a cloud resource, a portal setting, a CI/CD secret or variable, an account, a key, a local service). Nothing else on the same account, organization or machine. The role that did the set-up, or that told the owner how to do it, writes the entry in the same phase. Rule: role library `EngineeringTeam/_shared/rules-detail.md` → Setup record.

Never here: secrets; identifiers of this project's own resources (the names and ids of accounts, subscriptions, tenants and projects, resource names and ids, host names, IPs, URLs, user names, e-mail addresses), masked or not; command output; screenshots. Write a `<placeholder>` and say where the real value is found. Names that are the same for every customer of the provider are written as they are: a service, a permission, a built-in role (by its name, not its id), the label of a setting, a choice from the provider's fixed list (a tier, a size, a type, a region, on or off). A step nobody can state is written `not known`, never guessed.

This file is a record, not a script: a command here, a step or a check, is run only when the owner asks, one at a time, after the owner has seen the full command and confirmed it; never in an unattended run. The owner supplies the values, except a secret: the owner runs a step that needs one, and no role reads, asks for or shows a secret.

Two places set up differently (two clouds, two environments): repeat `Where` and `Steps` once per place, under the one entry.

## <what was set up, in plain words>

- Used by: <what in this project needs it — `path:line` or component>
- Where: <provider and service> — <environment>
- Done: YYYY-MM-DD by <owner | role> — method: <commands | portal | committed file `path`>
- Steps:
  1. <the command as it was run, every value a named placeholder>
  2. <or the click path: <page> → <section> → <button>; fields filled: <field label> = `<placeholder>`>
- Values: `<placeholder>` → <where the real value is found: the name of a configuration key, pipeline variable or secret-store entry (`path:line`), or the portal click path that shows it, never a link>
- Check: <the command or click path that shows it works>
- Status: <confirmed working YYYY-MM-DD | given to the owner, not confirmed | removed YYYY-MM-DD>
- Changes: <YYYY-MM-DD — what changed — why>
