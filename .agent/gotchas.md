# Gotchas

Failure patterns seen in this project, with the "Tell" that signals each.

## Testing

### supertest default import
- **Tell:** `TypeError: request is not a function` in an e2e test.
- **Wrong:** `import * as request from 'supertest';`
- **Right:** `import request from 'supertest';` (and `import { App } from 'supertest/types';`, typing the app `INestApplication<App>`).
- **Rule:** copy the import style from an existing generated test in the same project.

## Tooling / scaffolds

### Empty `.gitignore` from a generator
- **Tell:** `git add <dir> --dry-run` lists thousands of `node_modules/...` paths.
- **Fix:** write/fix `.gitignore` (include `/node_modules`, `/dist`, `.env`) *before* the first commit.

### Docker CLI present, daemon off
- **Tell:** `Cannot connect to the Docker daemon at unix://.../docker.sock. Is the docker daemon running?`
- **Fix:** `docker info >/dev/null 2>&1 || open -a Docker`, then poll `docker info` until it succeeds.

### Host port already allocated
- **Tell:** `Bind for 0.0.0.0:5432 failed: port is already allocated`.
- **Fix:** find the holder with `lsof -nP -iTCP:5432 -sTCP:LISTEN`; set a free port via env (e.g. `POSTGRES_PORT=5544`).

### Running a compiled app before building
- **Tell:** `Cannot find module '.../dist/main'`.
- **Fix:** use `npm run start` / `start:dev`, or run `npm run build` first. `start:prod` needs `dist/`.

---
Last updated: 2026-07-22
