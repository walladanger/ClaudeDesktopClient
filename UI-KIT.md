# claude-desktop-ui

A small, reusable shadcn-style component set themed for a warm paper / ink /
burnt-sienna palette. Built on Radix primitives and Tailwind v4. Plain JSX, no
TypeScript required.

18 items: `button` `input` `textarea` `label` `badge` `card` `dialog` `tabs`
`switch` `slider` `progress` `scroll-area` `select` `separator` `field` `stat`
`toaster` `warm-theme`

## Reusing it in another project

This ships as a **shadcn registry**, so any future project installs components
by URL — no copy-pasting between repos, and updates flow through.

Once this repo is pushed and the `public/r` folder is served (GitHub Pages, or
raw.githubusercontent.com):

```bash
# theme first — it defines the CSS variables everything else reads
npx shadcn@latest add https://YOUR_HOST/r/warm-theme.json

# then whichever components you need
npx shadcn@latest add https://YOUR_HOST/r/button.json
npx shadcn@latest add https://YOUR_HOST/r/dialog.json https://YOUR_HOST/r/tabs.json
```

Dependencies resolve automatically: installing `field` pulls in `label`, and npm
packages like `@radix-ui/react-dialog` are installed for you.

## Editing the components

Source of truth is `src/components/ui/*.jsx`. Edit those, then rebuild the
registry:

```bash
npx shadcn@latest build --output ./public/r
```

Commit the regenerated `public/r` — that folder is what consumers install from.

## Theming

Every component reads shadcn's standard CSS variables (`--background`,
`--primary`, `--border`, `--muted-foreground`…), which `src/index.css` maps onto
the warm palette for both light and dark. To re-skin the whole set for a
different project, change those variables — not the components.

Dark mode keys off a `dark` class on `<html>`.

## Why native `<select>`

`select.jsx` styles the native element rather than wrapping Radix Select. In a
desktop app the native dropdown gives correct keyboard behaviour and OS-native
rendering for free. Swap in `@radix-ui/react-select` if you need custom option
rendering, icons in options, or multi-select.
