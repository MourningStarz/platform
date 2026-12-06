# @homestuck/sdk starter

A minimal app built on `@homestuck/sdk`: React, Vite and TypeScript, with the SDK's styles and
components wired up.

> `@homestuck/sdk` is not published to npm yet. Until it is, `npm install` here fails; build the SDK
> and install the packed tarball instead (see "Before the SDK is published").

## Use it

Copy this folder, then install and start the dev server:

```sh
npm install
npm run dev
```

- `src/styles.css` imports everything the SDK ships with one line, and shows where your own CSS
  goes.
- `src/app.tsx` uses a `Button`, a `StyleSheet` theme override and the dark mode toggle.

To use Tailwind v4 instead of the prebuilt CSS, see the SDK README.

## Before the SDK is published

From the platform repo:

```sh
pnpm --filter @homestuck/sdk build
cd packages/sdk/dist && pnpm pack
```

Then in your copy of this folder: `npm install /path/to/homestuck-sdk-0.1.0.tgz`.
