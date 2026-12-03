# Git workflow

## Branch model

```
main ──●────────●────────●────────●────────●──▶
        \      /        /        /
         feat/api  feat/web  feat/docker  docs/evidence
```

- `main` is the integration branch and must stay green.
- Work happens on short-lived branches named `feat/<area>`, `fix/<area>`, `test/<area>` or
  `docs/<area>`.
- Branches merge with `--no-ff` so the feature boundary stays visible in history.
- Each branch has one logical purpose and a reviewable diff.

## Commit convention

[Conventional Commits](https://www.conventionalcommits.org/):

```
feat(api): add transactional dispatch assignment
fix(auth): revoke the token family when reuse is detected
test(tracking): cover out-of-order GPS projection
docs(deploy): document backup and restore
chore(ci): add Playwright smoke job
```

Rules:

- imperative subject, ≤ 72 characters;
- body explains *why*, not *what* (the diff shows what);
- reference the assessment or incident when relevant;
- no secrets, generated artefacts or `node_modules` in commits.

## Repository hygiene

`.gitignore` excludes:

- `node_modules`, `.next`, `dist`, coverage, Playwright reports;
- `.env` and `.env.*` except `.env.example`;
- Python `__pycache__`, `.pytest_cache`, `.venv`;
- OS/editor files.

`.dockerignore` mirrors this so images never ship secrets or local build output.

## Review checklist

A change is ready when:

- [ ] `npm run typecheck && npm run lint` pass;
- [ ] new behaviour has a test (API/web/Python as appropriate);
- [ ] migrations are additive and checksum-stable;
- [ ] error paths return the standard envelope;
- [ ] no secret, token or real customer data is introduced;
- [ ] docs updated when a contract, env var or runbook step changes.

## Evidence in this repository

The history is organised by assessment area, for example:

```bash
git log --graph --oneline --decorate
git show --stat <commit>
```

Each merge commit names the area it completes. The [`docs/ASSESSMENTS.md`](ASSESSMENTS.md) index
links the code, the test command and the written evidence, so a reviewer can verify a claim without
reading the whole repository.
