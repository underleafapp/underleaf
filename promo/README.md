# Underleaf teaser

A ~43 s, 9:16 Instagram Reel (1080 × 1920, 30 fps) that ends on "dropping in Jan".

- `stage/scenes/` holds eight Stageshow scenes, built on the kit vendored at
  `src/vendor/stageshow`: templates, the agent writing a section, an inline AI
  rewrite, diagrams and charts, live preview, teammates with comments, version
  history and export. They share the landing's paper cards and doodle avatars.
- `scripts/record.mjs` films each scene frame by frame on Stageshow's virtual
  clock into transparent PNGs (`public/clips/<scene>/`), so every render is identical.
- `scripts/music.py` synthesizes the soundtrack (~125 BPM, no licensing). Its
  whooshes land on the cuts, and the end card falls on a downbeat.
- `src/` is the Remotion composition: captions, doodles, transitions, the
  hook and the end card. Scene lengths live in `scenes.json`, which the
  recorder, the music and `src/timing.ts` all read.

```sh
cd promo
npm install
npm run record                   # film the scenes (Playwright + Chromium)
python3 scripts/music.py         # needs numpy + scipy
npm run render                   # out/underleaf-teaser.mp4
npm run studio                   # preview and scrub in Remotion Studio
npm run stage                    # play the scenes live at localhost:5199/?scene=agent
```

In this cloud container Remotion uses the preinstalled Chromium:
`npm run render -- --browser-executable=/opt/pw-browsers/chromium`.
