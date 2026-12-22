# Kfar Hirur · כפר הירעור

The public site lives in this repository. Vercel serves `main` at
[www.kfarhirur.com](https://www.kfarhirur.com). The older ChatGPT Sites
were experiments. They contain snapshots, sample events and unpublished copy.

## Preview and release

1. Start from current `origin/main`. Keep UI changes in the app under `src/`.
   Public pages read published Supabase content. Use the same project and
   public client configuration in Preview and Production. Never bundle privileged keys.
2. Run `npm ci`, `npm run lint`, `node --test tests/*.test.mjs` and `npm run build`.
   Test both voices on phone, tablet and desktop, including opening a teaser,
   expanding a moment, switching voices while scrolled and viewing photos.
3. Push the reviewed commit to `preview` for a Vercel Preview. Check the deployment
   SHA, page content, and the production domain after release. Keep `preview`
   fast-forward only. If main moves, integrate it and test the new commit again.
4. Release the tested commit by fast-forwarding `main` to the same SHA. Verify
   the public routes in a fresh signed-out browser. Confirm the fundraising
   total and payment link without submitting payments.

Published content changes are live in both environments. Keep the visibility
filters on items and blocks. The links on the home and fundraising pages
resolve the same published moment as the map, including its photos and sign.
No edits to a mock site or copied content fixtures are needed.

# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.
