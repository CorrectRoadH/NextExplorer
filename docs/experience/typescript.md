# TypeScript migration

All application modules, Vue scripts, tests, and development entry points in
`frontend/` and `backend/` use TypeScript. The Vue and Node projects have separate
compiler settings. The browser uses Vite and Vue SFCs. The server keeps CommonJS
and uses the Node 26 runtime to strip erasable types. Relative server requests
include the TypeScript filename, including directory indexes. Worker threads,
CLI scripts, tests, and the container use those same source files.

The context menu loads trusted `*.plugin.ts` modules at build time. Existing
plugins need to rename their entry file and adopt the menu contract. Access
checks, data formats, and HTTP endpoints stay with the existing backend.
The preview registry keeps its existing lifecycle and asynchronous close hooks.

Run `npm run typecheck` before publishing. Verify the UI bundle and the native
Node entry point as well as tests. Keep the deployment on the previous image
until both platform images start successfully. Rolling back the migration only
requires selecting the previous image.

## Type checking

The application projects include all source and tests. They allow inferred
parameters and nullable legacy values during the migration. CommonJS `require`
does not infer types across server modules. Prefer explicit parameter and
return types at those boundaries.

The separate `frontend/tsconfig.plugins.json` runs with `strict: true` for the
shared menu and preview contracts, the menu registry, and every menu plugin.
Use `satisfies MenuPlugin` on a default export for contextual types. Test a
new plugin with `npm run typecheck` and `npm run build`. The runtime uses Node
26.15.1. The TypeScript compiler stays on the 6.0 line supported by the current
ESLint parser.
