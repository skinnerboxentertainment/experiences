# Experiences

A static site of small three.js experiences built for phones first. Every push to `main`
runs `npm run check` and, if it passes, deploys the whole site to GitHub Pages:

- Gallery: https://skinnerboxentertainment.github.io/experiences/
- One experience: https://skinnerboxentertainment.github.io/experiences/play/<slug>/

Requests here usually arrive as a short spoken idea from a phone. The job is to turn it
into a playable link with as little back-and-forth as possible. Rendering, input, camera,
on-screen controls, options, HUD and saving are already solved in `engine/`; a new
experience is only its world and its rules, typically under 100 lines.

## Adding an experience

1. `npm run new -- <slug> "<Title>" "<One-line description>"`. The slug is lowercase
   letters, digits and hyphens (`neon-runner`). This creates `play/<slug>/` with
   `index.html`, `main.ts` and `meta.json`.
2. Edit `play/<slug>/main.ts`. Pick the control scheme and camera for the genre from the
   table in `engine/README.md`. `play/touch-demo` (third-person) and
   `play/crystal-clicker` (incremental with HUD and saving) are complete examples.
3. Run `npm run check`. It must pass; the deploy runs the same command and a failure
   means nothing ships.
4. Once the change is committed and pushed to `main`, the "Check and deploy" workflow
   publishes it; `gh run watch` shows the run.
5. Reply with the experience's URL.

Nothing else needs editing: the build and the gallery discover the new folder.

## Rules

- **Start from `createExperience`.** Do not create a renderer, canvas, frame loop or
  resize handler in an experience.
- **All input goes through `app.controls`.** Do not add `pointer*`, `touch*`, `mouse*`,
  `key*` or gamepad code in an experience. If a scheme is missing, add it to `engine/`.
- **All interface goes through `app.hud`.** Readouts, buttons, lists and messages. Do not
  hand-build page elements or CSS in an experience.
- **Phones first.** Design for a thumb on a touchscreen, in portrait or landscape, on a
  mobile connection. Keyboard and controller come free from the control scheme; never
  make them required.
- **Keep it light.** Prefer generated geometry and colour to downloaded assets. Put any
  assets in the experience's own folder and keep them small.
- **Experiences are independent.** One may import from `engine/`, `three`, and its own
  folder, never from another experience. Reach into `kit/` only for something `engine/`
  does not expose.
- **Changing `engine/` or `kit/` needs a test.** They are shared by every experience; a
  behaviour change goes in with a test in `test/` that fails without it.
- **Ask before** deleting an experience, changing repository settings, or adding anything
  that sends or collects data.

## Layout

```
play/<slug>/        one experience per folder
engine/             three.js runtime: page, loop, controls, camera rigs, HUD, saving
kit/                input library under the engine: touch, keyboard, gamepad, options
templates/starter/  what `npm run new` copies
gallery/            the index page; lists every play/*/meta.json
test/               unit tests, and a structure check for play/
```

## Commands

| Command | Does |
| --- | --- |
| `npm run new -- <slug> "<Title>" "<Description>"` | Scaffold a new experience |
| `npm run dev` | Dev server on port 5173; experiences are at `/play/<slug>/` |
| `npm run check` | Typecheck, lint, unit tests, production build into `site/` |
| `npm run preview` | Serve the built `site/` on port 4173 |
