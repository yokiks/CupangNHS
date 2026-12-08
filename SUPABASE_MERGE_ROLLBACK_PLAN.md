# Rollback plan: merging `feat/supabase-migration` into `main`

Prepared 2026-12-08. The plan covers merging the Supabase version into `main` and undoing that merge if needed. It does not cover a production go-live. Go-live needs its own plan once there is a production Supabase project and a Cloudflare Pages site.

## What the merge changes

| | Before (`main`) | After (`main`) |
|---|---|---|
| Commit | `53eeb4b` (PR #1 merge), same as `origin/main` | `53eeb4b` plus 23 commits, ending at `597a505` or later |
| Backend the frontend talks to | Express + MySQL in `server/` | Supabase: Postgres, Auth, Storage, Realtime and Edge Functions |
| Frontend env | `VITE_API_BASE_URL`, or the `/api` proxy | `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` |
| Build tool | Vite 5 | Vite 8 and plugin-react 6 |

- `main` has no commits that the branch lacks, so the merge has no conflicts.
- The 23 commits include the 5 commits from `fix/session-account-status` (`e3f7943` to `4e084a8`). Those are Express fixes and a deployment guide, and they touch `server/`. The merge brings them into `main` too.
- The merge deletes `arc/`, `server/archive/` and `src/utils/secureFiles.js`. All of them are unused.
- The merge itself changes no database. All Supabase migrations are already applied on `cupangnhs-dev`, independently of git. The repo has no CI or auto-deploy (`.github/workflows` doesn't exist), so merging deploys nothing.

**The risk is low.** Merging moves a branch pointer and starts no deploy. Undoing it is a git operation. Rolling back the *running system* only matters once someone deploys from `main` (see section 5).

## 1. Before merging

1. **Freeze the fallbacks.** Tag the current `main` and the MySQL fallback, and push the tags:
   ```
   git tag -a pre-supabase-main 53eeb4b -m "main before the Supabase merge"
   git tag -a mysql-fallback 4e084a8 -m "Last working Express + MySQL version"
   git push origin pre-supabase-main mysql-fallback
   ```
   Keep the `fix/session-account-status` branch. Don't delete it after the merge.
2. **Back up the dev database.** Take a schema and data dump of `cupangnhs-dev` (`npx supabase db dump` with and without `--data-only`), or download a backup from the dashboard. Free-plan daily backups aren't downloadable, so take your own. Store it outside the repo, because it holds student data.
3. **Gates on the branch tip.**
   - `npm run build`: passed on 2026-12-08. The 500 kB chunk warning is known.
   - `npm run test:db`: passed on 2026-12-08 ("all checks passed").
   - Dev server: `preview_start {name: "frontend"}`, the login page loads with no console errors, and a counselor can sign in. Recheck this right before merging.
4. **Known gaps that ship with the merge.** Accept them or fix them first:
   - **Bug: the response due date drifts 8 hours earlier on every save** (`AssessmentSection.jsx:16`). This is a small fix, worth landing before the merge.
   - **Bug: blank account-status badge** on the student profile (`StudentProfile.jsx:20,160`).
   - `tests/e2e/concern-flow.spec.js` and `playwright.config.js` still drive Express. `npm run test:e2e` doesn't test the Supabase app.
   - `DEPLOYMENT.md` and `STUDENT_CONCERN_OPERATIONS_RUNBOOK.md` still describe the nginx + Express + MySQL setup.
   - The `release:verify`, `server`, `dev:all` and `test:integration` scripts, the `/api` proxy, `axios` and `VITE_API_BASE_URL` remain. They are unused by `src`.

## 2. How to merge

Use a **pull request with a merge commit**, not squash and not fast-forward:

```
git push -u origin feat/supabase-migration
gh pr create --base main --head feat/supabase-migration
# merge on GitHub with "Create a merge commit"
```

A single merge commit lets you undo the whole change in one step (section 4) and keeps the 23 slice commits readable. Write down the merge commit's SHA in the PR.

## 3. After merging (smoke check)

On a fresh clone or a pulled `main`:
1. `npm ci`, then `npm run build` and `npm run test:db`.
2. Fill `.env` with the dev project's values, run `npm run dev`, then check login, the counselor dashboard, a student concern with an attachment, and a live notification.
3. If any check fails and you can't fix it within the day, roll back (section 4).

## 4. Rolling back the merge (code)

Choose the option that matches the situation.

**A. Revert the merge commit. This is the default.** It is safe once others have pulled, and it keeps history:
```
git checkout main
git pull
git revert -m 1 <merge-sha>
git push origin main
```
`main` is then identical to `53eeb4b` again. To bring the branch back later, revert the revert (`git revert <revert-sha>`). Merging the branch again won't work, because git considers its commits already merged.

**B. Reset `main` to the tag.** Do this only if nobody else has pulled the merge yet. It needs a force-push, and the repo owner must approve it:
```
git push --force-with-lease origin pre-supabase-main^{commit}:main
```

**C. Keep `main` and run the fallback.** If the Supabase version misbehaves only at run time, deploy from the `mysql-fallback` tag instead of changing `main`. That is the Express + MySQL version with the session fixes.

**Check after any option:** `git diff pre-supabase-main main` prints nothing (A and B), and `npm run build` passes.

## 5. Rolling back the running system

The merge alone doesn't reach this section. Use it once someone deploys from `main`.

| Piece | How to roll back | Data risk |
|---|---|---|
| Frontend (Cloudflare Pages, later) | Pages → Deployments → **Rollback** to the previous deployment, or point Pages at `mysql-fallback`/`pre-supabase-main` | none |
| Frontend (nginx VPS, as in `DEPLOYMENT.md`) | Check out `mysql-fallback`, run `npm ci && npm run build`, copy `dist/`, and restart the Express backend with pm2 | none |
| Supabase schema | No down migrations. Undo a bad migration with a new forward migration, or restore the dump from step 1.2. Never edit an applied migration. | restore loses everything written after the dump |
| Edge Functions | Redeploy the previous version from git: `npx supabase functions deploy <name> --project-ref <ref>` from the old commit | none |
| Auth users and Storage files | Live only in Supabase. A code rollback leaves them in place. MySQL has none of them, because the pilot starts fresh and nothing is migrated between the two. | Data written in Supabase does **not** carry over to the MySQL fallback. Export it first if it matters. |

**Decision rule.** Within the first day, roll back the code (option A or C) for any blocker you can't fix forward. After real users have submitted concerns in Supabase, prefer fixing forward. Rolling back would strand their records in Supabase.

## 6. Who does what

- Developer: tags, PR, merge, smoke check, revert.
- Repo owner (`yokiks/CupangNHS`): approves the PR, and must approve any force-push (option B).
- School Supabase account holder: the database backup and any restore.
