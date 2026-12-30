# L9 — Job monitoring backlog

## L9-03 · Reduce repeated batch reads across Gradebook and Job monitoring

Deferred beyond L9. A Gradebook → Job monitoring → Gradebook round trip currently reads the same delivery's batch three times. The shared Retry-After mechanism controls rate limits only.

- Measure repeat reads before choosing a reuse window. Keep the cache scoped to the authenticated session and delivery.
- Invalidate on grading, publication, regrading, delivery changes and session changes. Keep manual refresh and final status checks fresh.
- Never show a stored snapshot after access is denied. Check that errors, aborted reads and throttled responses cannot replace valid data.
- Verify fewer GETs during rapid navigation with an unchanged batch. Confirm updated counts after writes, isolation across classes and users, and no regression in 429 handling.
