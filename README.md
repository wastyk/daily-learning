# Daily Learning

One place to read the daily news briefing, the two country snippets and the world history slice, made to work well on a phone.

- **Today**: the day's three pieces at a glance (top 3 stories, the two countries with their maps, the history slice), with a progress bar as you read them.
- **Reader**: each piece in a clean reading view. Swipe through days with ‹ ›, and "Next" walks you from news to countries to history.
- **News**: every briefing by date.
- **World**: every country so far as a "passport" with its map, a search box, and the weekly quizzes, which you take right in the page: an overview map on top, one multiple-choice question per country with a zoomed map (neighbors labeled), then multiple-choice bonus questions, with your score saved.
- **History**: the route from Sumer to today, with what you've covered checked off, plus the Sunday wildcards.

Read state is saved on each device (in the browser), nothing is sent anywhere.

## Put it on your phone

Open the site in Safari, tap **Share → Add to Home Screen**. It opens full-screen like an app and keeps working offline for anything you've already opened. (On Android/Chrome: menu → **Install app**.)

## How content gets here

```
content/
  news/YYYY-MM-DD.md                  daily briefing
  geography/YYYY-MM-DD/snippet.md     daily country snippets + map PNGs
  history/YYYY-MM-DD.md               daily history slice
  quizzes/YYYY-MM-DD/quiz.json        weekly quiz: countries + multiple-choice bonus questions
  timeline.md                         the history route
  index.json                          built by scripts/build_index.py
```

A scheduled sync copies each day's new files from the daily runs into `content/` and pushes to `main`. The **Publish site** workflow rebuilds `content/index.json` and deploys to GitHub Pages on every push.

To add or fix something by hand, edit the markdown, run `python3 scripts/build_index.py`, and push.

`scripts/transcript_sync.py` is the importer the sync uses: it rebuilds the files from the daily runs' saved session pages.

## Preview locally

```
python3 -m http.server 8000
# open http://localhost:8000
```
