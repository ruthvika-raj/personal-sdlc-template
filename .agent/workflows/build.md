---
description: Execute an approved implementation plan using subagents and TDD.
---

# /build

Use this workflow to execute a structured implementation plan step-by-step.

## Core Principles
- **No Production Code Without a Failing Test**: The Iron Law of TDD.
- **Atomic Execution**: Complete one task, verify it, and commit it before moving on.
- **Systematic Verification**: Never assume it works because it "looks right".
- **Data First**: Verify data availability/structure before building the UI component that displays it.
- **P0 Standards**: Adhere to the checklists in **.agent/REFERENCE.md** during implementation.

## The Process

1. **Setup**
   - Read the implementation plan from `docs/plans/`.
   - Ensure you are in the correct context (checkout branch if needed).
   - **Scaffold gitignore gate**: Immediately after any code generator (`nest new`, `create-*`, etc.), run `git add <dir> --dry-run | grep -c node_modules`. If > 0, write/fix `.gitignore` *before* the first commit. Generators sometimes emit an empty `.gitignore`.
   - **Docker daemon check**: Before any `docker compose` command, confirm the daemon is running: `docker info >/dev/null 2>&1 || open -a Docker`, then poll until ready. The CLI can be installed while the daemon (Docker Desktop) is stopped.

2. **Debugging Protocol**
   - If a task fails more than once (same error or cycling through approaches), **stop and create a debug log** at `docs/debug-log-<topic>.md` with three columns: `Attempt | What was tried | Why it failed`.
   - Read this log before every subsequent attempt. This prevents Claude from re-trying approaches that already failed as context grows, and surfaces the actual constraint faster.
   - Delete the log once the task is resolved.

3. **Task Execution (Round-robin per task)**
   - For each task in the plan:
     - **RED**: Write the failing test as specified in the plan. Watch it fail. **Verify it fails for the *intended* reason** (e.g. a 404 for a missing route), not a setup error. When writing the first test in a scaffolded project, open an existing generated test and copy its import style exactly (e.g. `import request from 'supertest'`, not `import * as request`) — a wrong import produces a false red (like "request is not a function") that masks the real failure.
     - **GREEN**: Write minimal code to make the test pass.
     - **REFACTOR**: Clean up code while keeping tests green.
     - **COMMIT**: Use the exact commit command from the plan.
   - **Live Run Command**: To smoke-test a compiled-language app live, use the dev/watch script (`start:dev`/`start`), or run `build` first. `start:prod`-style scripts execute `dist/` and fail if nothing has been built yet.
   - **JSX Integration Check**: When inserting a new component into an existing page, ALWAYS `view_file` the full page first (not just the insertion point). Verify the JSX tree opens and closes correctly after your edit.
   - **UI Task Detection**:
     - When implementing UI components, auto-load `.interface-design/system.md` if exists
     - Apply craft principles from `ui-development` skill
     - Offer to save new patterns after completion

4. **Subagent Handoff (Optional)**
   - If a task is complex, you may spawn a subagent to handle the RED-GREEN-REFACTOR cycle, but you MUST review its work against the plan's success criteria.

5. **Technical Debt Discovery**
   - As you implement, actively look for existing technical debt, complex code that needs refactoring, or missing edge case handling.
   - If found, and it's out of scope for the current task, IMMEDIATELY add it to `BUGS.md` or the appropriate technical debt tracker.

6. **Progress Tracking**
   - Check off tasks in the plan file as they are completed.
   - Update `PROJECT_HISTORY.md` at the end of the session.

**Next Step**: Once all tasks are complete, use **/audit** for the final quality and UX check.
