---
name: dev-server
description: Start the current project's dev servers as background tasks — find the apps the repo holds, ask which to start when there are several, work out the right command for whatever stack each uses, reuse servers that are already running, wait until each is ready, and report the URLs. With `list`, report the running servers. Use when the user asks to start, run, or spin up the dev server or local app, or which dev servers are running.
argument-hint: "[list | start] [app names] [extra args]"
---

# Dev server

Start the dev servers for the project in the current working directory as
background tasks, confirm each is actually serving, and tell the user where
they are. An app is a part of the project with its own dev server: a workspace
package with a `dev` script, a compose service, a `Procfile.dev` entry, or a
frontend or backend folder with its own command. A single-app project has 1.

| Arguments | Do |
| --- | --- |
| `list` | Report the running servers (List) and stop. |
| `start`, or none | Find the apps, and ask which to start when there are several (steps 1–3). |
| App names, with or without `start` before them | Start those apps, with no question. |
| Anything else | Extra flags to pass through to the command. |

## List

Find each listening port (`lsof -nP -iTCP -sTCP:LISTEN`) whose process passes
the ownership check (below), and report them as a table: the app (the
listener's folder relative to the project root, `.` for the root), its URL,
and its process. With none, say that no dev servers are running for this
project. On Claude Code, the waffles plugin's hook answers `list` itself, with
the same table, before the skill runs; the skill gets `list` only where that
hook can't answer.

## Ownership check

A port that answers proves nothing: another project's server may hold it.
Never report a server as this project's unless it passes this check.

1. Find the listener: `lsof -nP -iTCP:<port> -sTCP:LISTEN -t`.
2. Get its working directory: `lsof -a -p <pid> -d cwd -Fn` (the line
   starting with `n`).
3. Compare real paths, not strings: resolve both sides with `pwd -P` (the
   same repo can be reached through symlinks or other mounts). The listener's
   directory must be the project root (`git rev-parse --show-toplevel`, then
   `pwd -P`) or inside it. A sibling worktree or a builder's clone of the same
   repo is a different project.
4. Docker: the listener is Docker's own process, so steps 1–3 can't match.
   Instead, confirm the port appears in `docker compose ps` run from this
   project.

If the check fails, the port belongs to something else. Say what it is
(`ps -o pid=,command= -p <pid>` plus its directory), and treat the port as
taken (step 5).

A review branch (`waffles-review`, which the waffles work-loop skill builds in the
main checkout to show several pull requests at once) is the main checkout's
project: one server serves it. When that branch is rebuilt, the running
server stays, if it reloads changed files; otherwise restart it once.

## 1. Find the apps

List the project's apps, each with its folder:

- Workspace packages (`pnpm-workspace.yaml`, the `workspaces` of
  `package.json`, Nx or Turborepo projects, a Cargo or Go workspace) that have
  a server command: a `dev`/`serve`/`start` script, or a `serve` target. Leave
  out libraries and tools with no server.
- Compose services that publish a port. Databases, caches, and queues are
  backing services (step 5), not apps.
- `Procfile.dev` entries, and the apps the project docs name ("start the API,
  then the web app").
- Separate frontend and backend folders (`web/` and `api/`, `client/` and
  `server/`) with their own commands.

A root script that only starts the others together (`turbo dev`, `bin/dev`
over a Procfile) is not an app of its own (step 3 says when to use it). If
there's no server at all (a library or CLI), say so and stop.

## 2. Already running?

For each app, check before starting anything:

- Background tasks from this session that are still running its server.
- Each listening port (`lsof -nP -iTCP -sTCP:LISTEN`) whose process passes the
  ownership check, with its working directory in the app's folder. A server
  that runs from the project root counts for the app its command starts.

Never start a second copy of an app that runs.

## 3. Choose the apps

- **App names in the arguments:** those apps. Report each one that already
  runs, with its URL, and start the rest.
- **1 app:** that one, with no question. If it already runs, report its URL
  and stop.
- **Several apps, all running:** report them as the List table and stop.
- **Several apps, some not running:** ask the user a multiple-choice question
  (`AskUserQuestion` on Claude Code) with multiple selection (`multiSelect` on
  Claude Code), whatever the number of apps left:
  - The question text names the apps that already run, with their URLs, then
    asks which of the others to start.
  - 1 option per app that is not running. Label: the app's name. Description:
    its folder and command, and what it needs, such as the API it calls.
  - Append ` (Recommended)` to each app you'd start: the one that contains the
    working directory, the apps the docs start together, and the backend a
    picked frontend calls.
  - When 1 app is left, the options are that app and "None", because the
    question tool needs 2 options.
  - Where the question tool limits the options per question (4 on Claude
    Code), split the apps across questions ("Apps to start (1 of 2)"), in 1
    call.
  - When the user picks none, or dismisses the question, report the running
    apps and stop.

When the user picks every app and none of them runs, a root script that starts
them all together is the one command to run, if the project has one.

## 4. Find each command

For each chosen app, use the first source that answers it:

1. **Project docs:** CLAUDE.md, AGENTS.md, README, CONTRIBUTING, `docs/`
   ("development", "running locally", "getting started").
2. **Project runners:** `bin/dev`, `Procfile.dev`, a `dev`/`serve`/`run` target in
   a Makefile, justfile, Taskfile, or mise tasks.
3. **Stack defaults:**

| Signal | Command |
| --- | --- |
| `package.json` | the `dev` script, else `serve`/`start:dev`/`start`; run with the package manager from `packageManager` or the lockfile (`pnpm-lock.yaml`, `yarn.lock`, `bun.lock*`, `package-lock.json`) |
| Turborepo / Nx / workspaces | the app's own `dev` script, through the workspace tool (`pnpm --filter <app> dev`, `npm run dev -w <app>`, `turbo dev --filter <app>`, `nx serve <app>`) |
| Rails | `bin/dev`, else `bin/rails server` |
| Django | `python manage.py runserver` (via `uv run`/`poetry run` if the project uses them) |
| FastAPI / Flask | `uvicorn <module>:app --reload` / `flask --app <module> run --debug` |
| Phoenix | `mix phx.server` |
| Go | `air` if `.air.toml` exists, else `go run .` (or the `cmd/<name>` that is the server) |
| Rust | `cargo watch -x run` if cargo-watch is installed, else `cargo run` |
| Hugo / Jekyll / Astro / etc. | the generator's serve command (`hugo server`, `bundle exec jekyll serve`, …) |
| Only `compose.yaml` / `docker-compose.yml` | `docker compose up <service>` |

If an app has several candidate commands and the docs don't settle it, ask
the user with the question tool, with your recommendation first.

## 5. Prerequisites

- **Dependencies missing** (no `node_modules`, no `.venv`, `bundle check`
  fails): install from the lockfile without changing it (`npm ci`,
  `pnpm install --frozen-lockfile`, `uv sync --frozen`, `bundle install`, …).
  Don't add or upgrade packages.
- **Env file:** if `.env.example` (or similar) exists and `.env` doesn't, don't
  invent values. Say what's missing and start anyway if the server can boot
  without it.
- **Backing services** (database, Redis, queues): if the docs say to start them
  first (e.g. `docker compose up -d db`), do it. Otherwise note them and
  continue.
- **Port taken by something else:** don't kill it. Use the tool's port flag or
  env var (`--port`, `PORT=`) to pick a free port. Give each chosen app its own
  port: 2 apps whose default is the same port can't both have it.

## 6. Start them

Start the chosen apps in order: backing services, then backends, then the
frontends that call them. Point a frontend at the port its backend got, when
that port isn't the default (the env var or flag the docs name).

Run each command as its own background task of the platform (on Claude Code, Bash
with `run_in_background: true`) from the directory it belongs in. Don't add
`&`, `nohup`, or `disown`; the harness tracks the task and captures its output.
Where the platform has no background task, start it with
`nohup <command> > <log> 2>&1 &` instead, and read `<log>` as the task's
output. Leave out flags that open a browser.

Wait until each is ready: use a background watch (Claude Code's Monitor tool)
with an until-loop that watches the task's output for a ready line ("Local:",
"ready", "listening on", "started server") or an error, and give up after
~2 minutes. Where the platform has no background watch, run the until-loop as
a shell command. It's up only when all of these hold:

- The background task is still running. "Address already in use" or
  `EADDRINUSE` in the output means it failed, even if the port answers.
- The port comes from this task's own output, not from config or defaults.
  Many tools quietly move to the next free port.
- That port passes the ownership check.
- `curl -sI` against that URL responds.

If one exits or errors, read the output, fix what's clearly fixable
(missing install, port clash), and retry once. Otherwise report the error, and
go on with the other apps.

## 7. Report

Keep it short: 1 table row per chosen app, plus the apps that already ran.

| App | Command and directory | URL | Background task |
| --- | --- | --- | --- |

- The task ID of each server you started, and that you can stop it on request
  (it also stops when the session ends)
- Anything skipped or missing (env vars, services not started, an app that
  failed to start)
