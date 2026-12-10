SLIC General — Corporate Event Gallery (static HTML prototype)

Open in a browser:
  index.html   Public website (Home, Events, Event gallery, Gallery, Branch/Department Explorer, Competitions, photo viewer)
  portal.html  Employee portal (Dashboard, Upload photographs, Competition entry, Submission history)
  admin.html   Administration + Gallery Design Studio
               (#/studio, #/studio/title, #/studio/palettes, #/studio/theme, #/studio/backgrounds, #/studio/home, #/studio/preview)

Structure:
  css/slic.css    All styles (shared, responsive: desktop / tablet <=1000px / mobile <=760px)
  js/common.js    Loads data/*.json, photo tile helper, header/footer, full-screen viewer
  js/public.js    Public site views + hash router
  js/portal.js    Employee portal views
  js/admin.js     Admin views + Design Studio
  images/         Logo, 65th mark, skyline footer, laurels
  images/albums/<event>/  One folder per event album (name.jpg = 1100px, name-t.jpg = 420px thumbnail)
  data/events.json  All events in one array: name, year, date, slogan, photo count, cover, "folder" (its image folder)
                    and photos as [["file", "caption"], ...]. Events with a date appear on the Events page.
  data/home.json    Home hero section: which events show (in order), their colours/titles, and the photos to display
  data/branches.json, departments.json, explorer-photos.json, competitions.json, submissions.json   Other site data

To add photos to an event, drop the JPGs in that event's images/albums/<event>/ folder and list the file names
(without .jpg) in that event's "photos" in data/events.json. Paths come from the event's "folder", so photos are referenced by name only;
use "other-event/name" to reuse a photo from another album. To add an event, add an entry to data/events.json and create its folder.
The data is loaded over HTTP, so serve the folder (e.g. `npx serve` or `python -m http.server`) instead of opening the files directly.

Branch Explorer draws Sri Lanka from the local data/sri-lanka-provinces.geojson file.
Boundary data credits: geoBoundaries (https://www.geoboundaries.org/) and
OpenStreetMap contributors (https://www.openstreetmap.org/copyright, ODbL).
data/branches-master.json records the source of branch locations. The map plots
only active records marked verified, using branch directions published by SLIC
General where available. The project directory also includes unmapped branches.
The number of photos listed for an event in data/home.json sets how many the homepage hero displays (3–9); the collage layout adapts automatically.
All data is illustrative; no backend is connected.
