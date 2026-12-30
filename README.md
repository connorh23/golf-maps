# golf-maps

Interactive maps of King County, WA golf courses. This is a static site with no build step: open `index.html` through any web server, for example `python3 -m http.server`.

GitHub Pages publishes the root of `main`, so every push to `main` goes live.

- `courses.json`: courses, holes and yardages
- `geo/`, `topo/`: course shapes and contour data
- `img/`, `scene/`: aerial photos and data for the rendered view

## Data credits

Imagery: USGS / USDA NAIP. Elevation: USGS 3DEP lidar. Course data: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), Overture Maps Foundation. Keep these credits visible on the map.
