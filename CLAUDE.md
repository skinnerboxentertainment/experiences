# Experiences

A static site of small three.js experiences built for phones first. Every push to `main`
runs `npm run check` (which includes a 180 KB per-page download limit) and the render
check, and if both pass, deploys the whole site to GitHub Pages:

- Gallery: https://skinnerboxentertainment.github.io/experiences/
- One experience: https://skinnerboxentertainment.github.io/experiences/play/<slug>/

Requests here usually arrive as a short spoken idea from a phone. The job is to turn it
into a playable link with as little back-and-forth as possible. Rendering, input, camera,
on-screen controls, options, HUD, sound, collision, game flow, effects and saving are
already solved in `engine/`; a new experience is only its world and its rules, typically
under 100 lines.

## Adding an experience

1. `npm run new -- <slug> "<Title>" "<One-line description>"`. The slug is lowercase
   letters, digits and hyphens (`neon-runner`). This creates `play/<slug>/` with
   `index.html`, `main.ts` and `meta.json`.
2. Edit `play/<slug>/main.ts`. Pick the control scheme and camera for the genre from the
   table in `engine/README.md`. Complete examples: `play/touch-demo` (third-person
   with collision), `play/crystal-clicker` (incremental with HUD and saving),
   `play/coin-rush` (a scored round with title and game-over screens) and
   `play/retro-pad` (classic D-pad with 2 or 4 face buttons).
3. Run `npm run check`, then `npm run smoke`. Both must pass; the deploy runs both, and
   a failure means nothing ships. The smoke run opens every experience in a phone-sized
   headless browser and fails if it errors or draws nothing.
4. Once the change is committed and pushed to `main`, the "Check and deploy" workflow
   publishes it; `gh run watch` shows the run.
   In a cloud session (started from the phone or claude.ai/code), push the session's
   own branch and open a pull request with `gh pr create`. The same checks run on the
   pull request; the person merges it from their phone, and that deploys it.
5. Reply with the experience's URL. From a cloud session, reply with the pull request
   link first, then the URL the experience will have once it is merged.

Nothing else needs editing: the build and the gallery discover the new folder.

## Rules

- **Start from `createExperience`.** Do not create a renderer, canvas, frame loop or
  resize handler in an experience.
- **All input goes through `app.controls`.** Do not add `pointer*`, `touch*`, `mouse*`,
  `key*` or gamepad code in an experience. If a scheme is missing, add it to `engine/`.
- **All interface goes through `app.hud`.** Readouts, buttons, lists and messages. Do not
  hand-build page elements or CSS in an experience.
- **Make it feel good by default.** Every player action gets a response: a sound
  (`app.sound`), and for hits and pickups a burst, popup or shake. Games with a score or a
  way to lose use `app.flow` for the title, game-over and restart screens. Characters
  that walk on a level use `app.collision` and a mover rather than hand-written ground
  checks.
- **Sounds are code, not files.** Use the built-in effects or a ZzFX parameter list.
- **Say how to play through the engine.** Put the game's one-line instruction in
  `controls({ hint })` or `flow({ hint })`, not in a toast; the engine words the control
  hints for the player's device and shows them once.
- **Bump the version when shipping a feature.** An experience with a title screen passes
  `version` to `app.flow`; raise it in each pull request that changes how the experience
  looks or plays, so a reload on the phone shows whether the new build arrived.
- **Stay under the size limit.** `npm run check` fails if a page downloads more than
  180 KB of gzipped JavaScript. Load anything large (a physics engine, models) with a
  dynamic `import()` only in the experience that needs it.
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
engine/             three.js runtime: page, loop, controls, camera rigs, HUD, sound,
                    collision, game flow, effects, saving
kit/                input library under the engine: touch, keyboard, gamepad, options
templates/starter/  what `npm run new` copies
gallery/            the index page; lists every play/*/meta.json
test/               unit tests, and a structure check for play/
smoke/              render check run before every deploy
```

## Commands

| Command | Does |
| --- | --- |
| `npm run new -- <slug> "<Title>" "<Description>"` | Scaffold a new experience |
| `npm run dev` | Dev server on port 5173; experiences are at `/play/<slug>/` |
| `npm run check` | Typecheck, lint, unit tests, production build into `site/`, size limit |
| `npm run smoke` | Build, then render-check every experience in headless Chromium (first run: `npx playwright install chromium`) |
| `npm run preview` | Serve the built `site/` on port 4173 |
