# golf-maps

Interactive maps of King County, WA golf courses. This is a static site with no build step: open `index.html` through any web server, for example `python3 -m http.server`.

GitHub Pages publishes the root of `main`, so everything merged to `main` goes live.

- `courses.json`: courses, holes and yardages
- `geo/`, `topo/`: course shapes and contour data
- `img/`, `scene/`: aerial photos and data for the rendered view

## Making a change

Put each change on its own branch and open a pull request into `main` with auto-merge on. It merges once the **Site checks** job passes. To run the same checks locally (Node 22 or later, and Chrome):

```
node .github/checks/files.mjs
npm ci --prefix .github/checks
node .github/checks/browser.mjs   # set CHROME_PATH if Chrome isn't at /usr/bin/google-chrome
```

## Data credits

Imagery: USGS / USDA NAIP. Elevation: USGS 3DEP lidar. Course data: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), Overture Maps Foundation. Keep these credits visible on the map.
