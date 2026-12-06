# Module instructions
Read root AGENTS.md and the assigned W23 issue.
TV2 owns API, modules, middleware and Prisma; TV6 owns queues, workers, integrations and processing. Shared domain/config/DTO changes require joint review. Two entrypoints, one npm workspace. No duplicate Prisma schema.
Use short-lived feature branches. Do not modify other modules without owner review. Tests and fixtures must be synthetic and authorized.
