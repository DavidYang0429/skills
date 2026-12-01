---
name: "cooldown"
description: "Use after finishing a development/testing task to clean up leftover resource-hungry processes (Playwright/Puppeteer headless browsers, runaway test processes) so the Mac does not keep overheating; also when the user mentions the machine is hot or processes were left running."
---

# Cooldown Skill (任务后清理 / 降温)

Run this cleanup after a work session. macOS only. Only kill processes that are clearly automation leftovers — never touch the user's everyday apps.

## 1. Find leftover automation browser processes

```bash
ps -Ao pid,ppid,pcpu,etime,command | grep -iE 'playwright|--headless|--enable-unsafe-swiftshader|puppeteer' | grep -v grep
```

Cleanup targets match any of these traits:
- `--user-data-dir` pointing to `/var/folders/.../playwright_chromiumdev_profile-*` or a project-local `.playwright-cli/` temp profile
- `--headless` or `--enable-unsafe-swiftshader` (software rendering = major heat source)
- chrome/chromium child processes spawned by `node` / `playwright` / test scripts

**Red line**: do NOT kill the user's regular Chrome/Edge/Safari main processes (no automation flags, user-data-dir under `~/Library/Application Support/`). If unsure, ask the user first.

## 2. Snapshot current top CPU consumers

```bash
top -l 2 -o cpu -n 10 -s 2 | tail -14
```

Record the `CPU usage` line. If other suspicious hogs appear (runaway node/python, mds_stores, etc.), report them and let the user decide.

## 3. Kill the leftovers

- For each confirmed automation browser, find its parent browser main process and `kill <parent PID>`; wait 3 seconds.
- If still alive, `kill -9 <parent PID>`.
- Re-check with `pgrep -fl` on the signature keywords to confirm the whole process tree is gone.

## 4. Re-measure and report

```bash
top -l 2 -o cpu -n 5 -s 2 | grep -E 'CPU usage|Load Avg' | tail -2
```

Report concisely: which processes were killed (PID + identity), CPU idle before vs after, and any remaining high-CPU processes the user should know about.
