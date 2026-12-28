# Jixuan Leng Website

Personal site built with Jekyll. Pushing `main` deploys it.

| To change | Edit |
| --- | --- |
| Intro, news, education, research, service | `_data/home.yml` |
| Name, avatar, email, links | `_data/profile.yml` |
| Papers | `_bibliography/papers.bib` |
| Header links | `_data/navigation.yml` |
| Playlist | `_data/music.yml` |
| Colours, spacing, type | `_includes/css/base.css` |

In `papers.bib`, `selected={true}` puts a paper on the home page, `preview={...}` is its figure and `abbr={...}`
its tag. The small pictures of each paper are made during the deploy.

Run it locally with `bundle exec jekyll serve`. To see the pictures of a new paper there as well:
`npm ci --prefix _scripts && node _scripts/previews.mjs`.

The visitor globe and the music come from `globe-worker/`, which is deployed on its own:
`npx wrangler deploy --config globe-worker/wrangler.toml`.

Every script and style sheet says at its top what it does.

Font: Commissioner (SIL Open Font License, `assets/fonts/OFL.txt`). Icons: Simple Icons (CC0). Papers on phones: PDF.js (Apache 2.0).
