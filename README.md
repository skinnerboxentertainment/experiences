# Experiences

Small touch-first web experiences, one folder each, deployed together as one static site.

- **Play:** https://skinnerboxentertainment.github.io/experiences/
- **Add one:** create `play/<slug>/` with `index.html`, `main.ts` and `meta.json`, then
  push to `main`. [CLAUDE.md](CLAUDE.md) has the steps and the rules.
- **Input library:** [kit/](kit/README.md) handles touch, keyboard and gamepad for every
  experience.

```
play/<slug>/   one experience per folder
kit/           shared input library, no runtime dependencies
gallery/       the index page; lists every play/*/meta.json
test/          unit tests for kit/ and a structure check for play/
```

`npm install`, then `npm run dev` to work locally or `npm run check` to run everything
the deploy runs.
