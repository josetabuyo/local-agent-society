# Handoff 2026-12-29 — small cleanups (approved by José)

Three small tasks, all already approved; just do them.

1. **Delete the junk Alpha chat history.** `backend/data/chat-history/Alpha.jsonl`
   (73 lines) was written by turn-hook tests that posted to the real backend.
   The leak is fixed in v1.20.5 (`tests/conftest.py` autouse fixture
   `_turn_hook_never_speaks_on_the_real_machine`). Delete the file.
2. **Publish the public front page on GitHub Pages.** `docs/index.html`
   (commit b6e52e6). Enable Pages for the repo from `main` / `docs`
   (`gh api -X POST repos/{owner}/{repo}/pages ...`), then check the URL loads.
3. **Delete the old page.** `git rm docs/boarding.html` — `docs/index.html`
   replaces it. Check nothing links to it first (`grep -rn boarding.html`).

Commit, push. No release notice needed unless a version is bumped.
