# Frontend — REVIEW

One React SPA with Student and Lecturer layouts. The current UI is a local presentation prototype built from reusable components and explicit demo data; it does not connect to a backend or persist changes.

## Structure

- `src/layouts/`: shared role-aware application shell and navigation.
- `src/shared/components/`: reusable page header, panel, status badge, metric card, table, and feedback states.
- `src/features/student/`: Student assignment list, detail, join, and local file-selection preview.
- `src/features/lecturer/`: Lecturer overview, assignment wizard preview, gradebook, submission review, batch upload preview, and job status view.
- `src/features/*/*Data.ts`: presentation-only demo rows, kept separate by role. Student data deliberately has no score or unpublished fields.

Run from the repository root with Node 24 after the shared root lockfile has been coordinated and updated:

```bash
npm run dev --workspace apps/web
```

Do not use the local demo values as API fixtures or contract examples. Use approved synthetic HTTP fixtures when backend integration is authorized. Never show unpublished scores or internal job metadata in Student views. The file selection preview only displays filename and size; it does not read or upload source contents.

The assigned W23 issue and private Lite Pack remain the source for approved behavior. Keep P0 before P1, record actual verification output, and request independent review. G0 remains OPEN.
