# Experiences

Small three.js experiences built for phones first, one folder each, deployed together as
one static site.

- **Play:** https://skinnerboxentertainment.github.io/experiences/
- **Add one:** `npm run new -- <slug> "<Title>" "<Description>"`, edit
  `play/<slug>/main.ts`, push to `main`. [CLAUDE.md](CLAUDE.md) has the steps and rules.
- **Runtime:** [engine/](engine/README.md) provides the page, frame loop, controls for
  touch, keyboard and gamepad, camera rigs, HUD, sound, collision, game flow, effects and
  saving.
- **Input library:** [kit/](kit/README.md) sits under the engine.

```
play/<slug>/        one experience per folder
engine/             three.js runtime shared by every experience
kit/                input library, no runtime dependencies
templates/starter/  what `npm run new` copies
gallery/            the index page; lists every play/*/meta.json
test/               unit tests, and a structure check for play/
smoke/              render check run before every deploy
```

`npm install`, then `npm run dev` to work locally. `npm run check` and `npm run smoke`
run everything the deploy runs.
