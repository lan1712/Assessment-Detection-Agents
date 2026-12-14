# Module instructions
Read root AGENTS.md and the assigned W23 issue.
Python 3.12 candidate. Use validated evidence. No direct database access, publication or paid calls. Mock is the default. CLI, tests and CI must stay offline with respect to providers.

## #53 local MVP exception approved by the team lead
- Only a human-started AI Harness in explicit GEMINI mode may perform inference for the authenticated Worker assessment route. No live calls by automation or during development tests.
- Use only the agreed Gemini 3.1 Flash-Lite Free Tier model on a dedicated project without billing. Verify the project and exact key before each generation. Stop if verification fails or billing is linked.
- Require reviewed Gemini request and snapshot schemas, a zero-cost reservation, approved synthetic problem/source/rubric digests and the agreed Mock Similarity profile. No real student data, identifiers, hidden tests, toolkit documents or private prompt text may be sent.
- Return errors to the Worker. Never retry via Mock or publish a simulated result as real. Switching to Mock requires an explicit restart and a matching Mock profile. This exception does not approve production, shared DTO changes or G0/G1.
Use short-lived feature branches. Do not modify other modules without owner review. Tests and fixtures must be synthetic and authorized.
