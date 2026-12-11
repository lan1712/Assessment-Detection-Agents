# Frontend dependency proposal

Status: selected for the initial React scaffold by the frontend owner. Root lockfile update and installation remain pending coordination with Nghĩa and Tài.

Version check date: 2026-12-10. All versions below are exact pins (no ranges or `latest` tags).

## Runtime dependencies

| Package | Proposed version | Purpose |
|---|---:|---|
| `react` | `19.3.1` | UI component library; current stable React release checked on npm. |
| `react-dom` | `19.3.1` | Browser renderer; deliberately kept at the same version as React. |
| `react-router` | `8.5.3` | Client-side routing for Student and Lecturer areas in the single SPA. |

## Development dependencies

| Package | Proposed version | Purpose |
|---|---:|---|
| `vite` | `8.4.2` | Development server and production bundler. |
| `@vitejs/plugin-react` | `6.3.1` | React JSX transform and Fast Refresh for Vite. |
| `typescript` | `7.0.2` | Type checking and TypeScript compilation support. |
| `@types/react` | `19.3.3` | React type declarations; npm publishes this for the TypeScript 7.0 tag. |
| `@types/react-dom` | `19.3.0` | React DOM type declarations; peer dependency is `@types/react`. |
| `tailwindcss` | `4.3.5` | Utility-first CSS framework. |
| `@tailwindcss/vite` | `4.3.5` | First-party Tailwind v4 integration for Vite; kept in sync with `tailwindcss`. |

## Compatibility notes

- React and React DOM are pinned to the same stable release, `19.3.1`.
- `@vitejs/plugin-react` `6.3.1` declares Vite `^8.0.0` as a peer dependency. Vite `8.4.2` satisfies that range. Both require Node `^20.19.0 || >=22.12.0`; the repository's Node 24 target satisfies it.
- Tailwind CSS and its Vite plugin are both pinned to `4.3.5`, following Tailwind's documented Vite plugin setup.
- TypeScript `7.0.2` is stable. The published React type declarations include TypeScript 7.0 compatibility tags.
- React Router is proposed because the frontend is one SPA with two role layouts. Confirm the team's preference for Declarative routing before adoption; it is not required if the approved PoC has a single view.
- These checks establish published version/peer-range compatibility. The initial React/Vite files and scripts now exist, but packages have not been installed and the app has not been built or smoke-tested because root lockfile coordination is pending.

## Coordination and next steps

1. Ask the frontend/backend owners to review this exact dependency set and confirm the required Node 24 toolchain.
2. Coordinate with Nghĩa and Tài before changing the shared root `package-lock.json`; install from the root npm workspace only after coordination.
3. If approved, add the runtime packages to `dependencies` and tooling/type packages to `devDependencies` in `apps/web/package.json`, then review the complete lockfile diff together.
4. Add or adjust dependencies only when the approved W23 scope requires them. This proposal does not approve business implementation, fixture publication, or any new API.

## Sources checked

- [React 19.3 release announcement](https://react.dev/blog/2026/09/09/react-19-3) and [React versioning policy](https://react.dev/community/versioning-policy).
- [React](https://www.npmjs.com/package/react), [React DOM](https://www.npmjs.com/package/react-dom), [Vite](https://www.npmjs.com/package/vite), [@vitejs/plugin-react](https://www.npmjs.com/package/@vitejs/plugin-react), [TypeScript](https://www.npmjs.com/package/typescript), [@types/react](https://www.npmjs.com/package/@types/react), [@types/react-dom](https://www.npmjs.com/package/@types/react-dom), [React Router](https://www.npmjs.com/package/react-router), [Tailwind CSS](https://www.npmjs.com/package/tailwindcss), and [@tailwindcss/vite](https://www.npmjs.com/package/@tailwindcss/vite).
- [Vite 8 Node.js requirements](https://vite.dev/blog/announcing-vite8), [plugin-react 6.3.1 peer dependencies](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react/package.json), and [Tailwind Vite integration](https://tailwindcss.com/docs/installation/using-vite).
