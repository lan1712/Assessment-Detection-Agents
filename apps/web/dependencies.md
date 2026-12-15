# Frontend dependencies

The workspace is installed. On 2026-12-15, `npm ls --depth=0 --workspace=apps/web` reported all ten direct dependencies at the exact versions below. Type checking, production build and a local Chrome smoke check used Node 24. See [verification](README.md#verification).

## Runtime dependencies

| Package | Installed version | Purpose |
|---|---:|---|
| `react` | `19.3.1` | UI component library. |
| `react-dom` | `19.3.1` | Browser renderer; deliberately kept at the same version as React. |
| `react-router` | `8.5.3` | Client-side routing for Student and Lecturer areas in the single SPA. |

## Development dependencies

| Package | Installed version | Purpose |
|---|---:|---|
| `vite` | `8.4.2` | Development server and production bundler. |
| `@vitejs/plugin-react` | `6.3.1` | React JSX transform and Fast Refresh for Vite. |
| `typescript` | `7.0.2` | Type checking and TypeScript compilation support. |
| `@types/react` | `19.3.3` | React type declarations. |
| `@types/react-dom` | `19.3.0` | React DOM type declarations; peer dependency is `@types/react`. |
| `tailwindcss` | `4.3.5` | Utility-first CSS framework. |
| `@tailwindcss/vite` | `4.3.5` | First-party Tailwind v4 integration for Vite; kept in sync with `tailwindcss`. |

## Installation and changes

Install from the repository root with `npm ci` on a clean checkout. Keep React and React DOM aligned and update Tailwind together with its Vite plugin. Coordinate shared lockfile changes with the backend owners. Step 6 used the installed packages without modifying the manifest or shared lockfile.
