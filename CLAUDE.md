# Experiences

A static site of small touch-first web experiences. Every push to `main` runs
`npm run check` and, if it passes, deploys the whole site to GitHub Pages:

- Gallery: https://skinnerboxentertainment.github.io/experiences/
- One experience: https://skinnerboxentertainment.github.io/experiences/play/<slug>/

Requests here usually arrive as a short spoken idea from a phone. The job is to turn it
into a playable link with as little back-and-forth as possible.

## Adding an experience

1. Pick a slug: lowercase letters, digits and hyphens (`neon-runner`).
2. Create `play/<slug>/` with three files. Copy `play/touch-demo/` as the starting point.
   - `index.html`: keep the viewport meta, the `#stage` wrapper and the safe-area padding.
   - `main.ts`: the experience.
   - `meta.json`: `{ "title", "description", "added": "YYYY-MM-DD" }`. The gallery lists it
     from this file, newest first.
3. Run `npm run check`. It must pass; the deploy runs the same command and a failure
   means nothing ships.
4. Once the change is committed and pushed to `main`, the "Check and deploy" workflow
   publishes it; `gh run watch` shows the run.
5. Reply with the experience's URL.

Nothing else needs editing: the build and the gallery discover the new folder.

## Rules

- **All input goes through `kit/`.** Do not add `pointer*`, `touch*` or `mouse*` listeners
  in an experience. Register a `Joystick`, `TouchButton` or `GestureSurface` on the
  `InputSystem` router and read an `ActionMap`. `kit/README.md` documents the API.
- **Phones first.** Assume a touchscreen in portrait or landscape, no keyboard and a
  mobile connection. Bind keyboard and gamepad (`Gamepads`, Xbox button names) too, as
  extra sources on the same actions.
- **Tunable controls go through `Options`.** Sensitivity, inversion, handedness, dead
  zone and control visibility are declared in an options schema and shown with
  `mountOptionsPanel` behind a gear button, as `play/touch-demo/` does. No hard-coded
  player preferences.
- **Keep it light.** Cap `renderer.setPixelRatio` at 2. Put assets in the experience's
  own folder and keep them small; prefer generated geometry and colour to downloads.
- **Experiences are independent.** One may import from `kit/` and from its own folder,
  never from another experience.
- **Changing `kit/` needs a test.** It is shared by every experience; a behaviour change
  goes in with a test in `test/` that fails without it.
- **Ask before** deleting an experience, changing repository settings, or adding anything
  that sends or collects data.

## Commands

| Command | Does |
| --- | --- |
| `npm run dev` | Dev server on port 5173; experiences are at `/play/<slug>/` |
| `npm run check` | Typecheck, lint, unit tests, production build into `site/` |
| `npm run preview` | Serve the built `site/` on port 4173 |
