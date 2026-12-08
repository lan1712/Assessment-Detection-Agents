# W23-TV2-01 — dependency pin proposal

REVIEW ONLY, 2026-12-08 (ICT). No package manifest or lockfile changes are authorized by this proposal.

| Package | Proposed exact pin | Placement | Registry engine/compatibility metadata |
| --- | --- | --- | --- |
| `typescript` | `5.9.3` | backend devDependency | Node `>=14.17`; global compiler reports this version under Node 24; workspace typecheck pending. |
| `express` | `5.3.0` | backend dependency | Node `>=18`; runtime test pending. |
| `prisma` | `6.19.3` | backend devDependency | Node `>=18.18`; TypeScript peer `>=5.1.0`. |
| `@prisma/client` | `6.19.3` | backend dependency | Node `>=18.18`; TypeScript peer `>=5.1.0`; match Prisma CLI pin. |
| `@types/express` | `5.0.6` | backend devDependency | Matches Express major 5. |
| `@types/node` | `24.19.4` | backend devDependency | Node 24 type definitions. |
| `npm` | `11.6.2` | installed toolchain | Retained after the Node upgrade; scaffold `npm ci` verified on Node 24. |
| Node.js | `24.23.0` | installed toolchain | User explicitly authorized installation; official Windows x64 MSI verified by SHA256 and Authenticode signature. Satisfies existing `.nvmrc` and root engines. |

Evidence: read-only npm registry metadata for these exact versions on 2026-12-08. Registry engine ranges are compatibility prerequisites, not proof that the stack works together. Prisma 6 is deliberately retained as the role's candidate major. Prisma 7 is outside this proposal.

Metadata endpoints: `https://registry.npmjs.org/<package>/<version>` (encode `/` in scoped package names). TypeScript, Express and type-package candidates were selected from stable versions in their proposed major; Prisma CLI and client were additionally checked at the explicit matching version. This proposal does not claim that each pin is the latest release or security-approved.

Node 24 provisioning and existing scaffold installation are now verified. Official installer: `https://nodejs.org/dist/v24.23.0/node-v24.23.0-x64.msi`; checksum reference: `https://nodejs.org/dist/v24.23.0/SHASUMS256.txt`. Verified SHA256: `5e6c7258bab9ddd24238a9382baefc29367aa08ed95667e5221a0436f30489ad`.

After owner approval, install the proposed application dependency versions in the existing backend workspace using the root npm workspace mechanism and `.npmrc` (`save-exact=true`, `engine-strict=true`). Review the root lockfile diff, then verify clean `npm ci` on Node 24. Confirm API/worker module format, Prisma generation requirements, transitive dependencies and vulnerabilities before adoption. Do not generate a second backend package or a second lockfile.

No bcrypt/JWT, worker dependency, database adapter, Prisma generation, schema or migration is included in this setup proposal. Later issues need their own scoped review.
