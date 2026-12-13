# StockFlow frontend

The React and TypeScript client uses Vite, Tailwind CSS and shadcn/ui. Follow the [root setup guide](../README.md#run-locally) to configure Django and MySQL.

Run `npm ci` and `npm run dev` from this directory. Open [localhost:5173](http://localhost:5173). Vite proxies API requests to Django. Keep secrets out of `VITE_` variables.

Run `npm run lint`, `npm run typecheck`, `npm run test` and `npm run build` for local checks. Read the [browser testing instructions](../docs/TESTING.md) before running `npm run test:e2e` against a disposable MySQL test schema.
