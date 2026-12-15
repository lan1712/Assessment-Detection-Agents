# Shared agent instructions — REVIEW
- Read the assigned W23 issue, module README/AGENTS and approved access-controlled role materials. Do not re-init AI DevKit.
- Work on one short-lived feature branch; plan, obtain scoped approval, test before new behavior, verify and request independent review.
- Keep one SPA, one backend package with API and worker entrypoints; no new API, table, queue or service without review. Shared database and DTO changes require both backend owners and affected consumers.
- Synthetic only. No untrusted code execution before the approved sandbox gate, no host fallback, no paid calls, no secret or real data publication. Mock is explicit. Live calls are prohibited except for the narrowly scoped #53 Worker demo described in services/ai-harness/AGENTS.md.
- Do not publish internal contracts, source documents or fixtures without authorization. Do not autonomously push, merge, deploy, change access, spend budget or mark G0/G1 passed.
- Report commands, exit codes, failures, blockers and actual evidence; no fabricated PASS. No business implementation until scoped approval is recorded.
