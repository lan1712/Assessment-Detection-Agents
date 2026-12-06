# Backend API & Worker — REVIEW

TV2 owns API, modules, middleware and Prisma; TV6 owns queues, workers, integrations and processing. Shared domain/config/DTO changes require joint review. Two entrypoints, one npm workspace. No duplicate Prisma schema.

Start with the assigned W23 issue and private Lite Pack. Exact dependencies are pending. No runnable business logic is included; only implement approved PoC scope. Record real test output and blockers. P0 before P1.
