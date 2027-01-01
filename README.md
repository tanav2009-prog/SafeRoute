# SafeRoute

SafeRoute is a small driving-route explorer for U.S. addresses, built with plain HTML, CSS, and JavaScript. It displays OpenStreetMap routes on Google Maps, shows Google's live traffic layer, and can follow your device's location. Supported address country codes are the United States, American Samoa, Guam, Northern Mariana Islands, Puerto Rico, U.S. Minor Outlying Islands, and U.S. Virgin Islands, subject to provider coverage.

## Get started

1. Create a Google Maps Platform API key, enable the **Maps JavaScript API**, and enable billing if Google requires it. Restrict the key to your website's HTTP referrers and the Maps JavaScript API. See [Google's setup guide](https://developers.google.com/maps/documentation/javascript/get-api-key).
2. From this folder, run `python3 server.py`. The server listens only on your computer and provides the U.S. Census address lookup. A plain `python3 -m http.server` cannot provide that lookup.
3. Open `http://localhost:8000`, enter your browser-restricted key once, and select **Load map**. SafeRoute saves the browser key in a private plaintext file at `~/.config/saferoute/maps-key`, outside the project. Browsers and other users with access to this local server can retrieve the key. Restrict it in Google Cloud. Both localhost and 127.0.0.1 use the same file. A previously saved browser key migrates after the map loads if no server key exists. If server storage fails, browser storage is used instead. **Remove saved map key** clears the server file and this browser's copy. Other browsers may still have old browser-only copies.
4. Enter a U.S. start and destination, or use **Use my location**, then select **Find routes**. Allow location access if prompted. The starting field shows an approximate nearby mapped address, while routing uses the live GPS coordinates. Stop tracking to restore the previous typed starting point. Select a route to highlight it, and open **Turn-by-turn directions** to preview its steps. Use **Refresh routes** to request updated results.

Route distances are shown in miles, and short turn-by-turn distances are shown in feet.

No build step or package installation is needed. Geolocation requires localhost or HTTPS.

## How it works

- [Photon](https://photon.komoot.io/) offers U.S. starting-point and destination suggestions and reverse-geocodes GPS coordinates to a nearby mapped address. Address and location results without a supported country code are rejected; reverse-geocoding is approximate and may be unreliable near borders. Both trip endpoints must be in the U.S. or supported territories, but a returned driving route may cross an international border. For a house number and street without a city or ZIP, the app may offer street matches; select one to check the number with the [U.S. Census Geocoder](https://geocoding.geo.census.gov/). A street match alone does not confirm the house exists. Adding the city and two-letter state abbreviation or ZIP code can improve results. The Census Geocoder covers the U.S., Puerto Rico and U.S. Island Areas, not other countries; its coordinates are interpolated from address ranges and are approximate, so check the map. [Nominatim](https://nominatim.org/) finds addresses entered without a suggestion; if it cannot find the house number for a complete U.S. address, the app tries the Census Geocoder. The public [OSRM demo service](https://project-osrm.org/) returns driving routes and estimated times. OSRM's times **do not include live traffic**. Google displays a separate live traffic layer where available.
- [Overpass API](https://overpass.private.coffee/) queries OpenStreetMap's explicitly tagged `hazard` features near up to 12 evenly spaced samples of each route; for mapped ways and relations, the returned center point is used. The app compares counts only when the routes' counts differ. "Fewer mapped hazards" is a rough comparison of those samples, **not a safety rating**. Missing, old, or incorrect map data, unsampled segments, crime, collisions, weather, lighting, and many other risks are not accounted for. A count of zero does not mean a route is safe. Use your judgment and follow road conditions.
- The fastest choice uses OSRM's time estimate. Alternative routes are not always available, and several labels may refer to the same route. The experimental safety score is separate from the selected routing preference.
- Each route also shows active work-zone records from [Washington State DOT](https://wzdx.wsdot.wa.gov/api/v4/WorkZoneFeed) and offense records from [Seattle Police](https://data.seattle.gov/Public-Safety/SPD-Crime-Data-2008-Present/tazs-3rd5) from the last 30 days. The browser checks records within approximately 500 feet of the full route geometry in each coverage area. Nearby records may relate to parallel roads or overpasses. Work-zone coverage is limited to Washington state roads and may omit local roads; police data covers Seattle only, is delayed, and locations are blurred to a block. Counts refer to offense records, not necessarily distinct incidents. If the police query reaches its limit, the count is partial. Data from outside these areas is not available here, and zero records does not mean a route is safe. Seattle crash history covers 90 days from [Seattle DOT](https://www.arcgis.com/home/item.html?id=0d31724b2d254be4905d30f0c440336e). Reports can be stale or incomplete; OSRM may still route through a closure. Verify road conditions before traveling.
- Weather descriptions, temperature, and wind are current model estimates from [Open-Meteo](https://open-meteo.com/en/docs) at the same 12 sample points. The app also checks active [National Weather Service alerts](https://www.weather.gov/alerts) at the start, a middle sample, and the end. Alerts may include flooding, ice, fog, or severe weather, but can be missed between samples or when a service is unavailable. The app also samples hourly forecasts near expected passage times for departure now using [OSRM segment durations](https://project-osrm.org/docs/v5.24.0/api/) or a constant-speed fallback. These estimates may change rapidly and do not measure road conditions. Refresh the route and consult official alerts before traveling; the routing service does not avoid hazardous weather.
- While location tracking is active, your position updates on the map. After you request routes from your location, the app refreshes the route at most every two minutes when you have moved at least 100 meters and have a recent location fix. You can also refresh manually. Route and hazard data are not guaranteed to be real-time. Refreshing reapplies the selected preference.

Overpass receives sampled road node IDs and locations. The page keeps the most recent successful road query in memory for five minutes. Partial starting and destination addresses and location coordinates are sent to Photon for suggestions or reverse geocoding. Complete U.S. addresses may be sent to the U.S. Census Bureau through the local server. Route sample coordinates are sent to Open-Meteo and the National Weather Service for weather estimates and alerts. For routes near Seattle the browser requests the city boundary, collisions and recent Seattle offense records, and the local server requests the Washington work-zone feed; route coordinates are matched locally and are not included in those two requests. Address searches, route coordinates, and sampled route coordinates are sent to the respective public services; Google receives map requests and the displayed location. Don't use sensitive locations. These public demonstration services have usage limits and may be unavailable; they are suitable for a school project, not production or emergency navigation. Review their usage policies before deploying. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

## Georgia and nearby states

SafeRoute includes 19,471 geolocated fatal crashes from NHTSA FARS [2023](https://static.nhtsa.gov/nhtsa/downloads/FARS/2023/National/FARS2023NationalCSV.zip) and [2024](https://static.nhtsa.gov/nhtsa/downloads/FARS/2024/National/FARS2024NationalCSV.zip). This historical snapshot covers Georgia, Alabama, Florida, Tennessee, North Carolina and South Carolina. All alternatives must stay within 24–37° N and 90–75° W. The browser counts crash sites within 150 meters of the path. Each record represents one fatal crash, regardless of the number killed. Nonfatal crashes and missing coordinates are excluded. Rebuild with `python3 data/build_fars.py /path/to/2023.zip /path/to/2024.zip`.

For trips around Atlanta the browser also requests the [Atlanta Police public feed](https://opendata.atlantapd.org/) for the last 30 days by report date and a reporting area polygon. It sends no route coordinates to these feeds. Offense counts require route vertices inside the polygon. Reporting delays, approximate locations and missing records affect comparisons. Use the crashes preference for routes outside the two cities.

## Experimental safety score

The 1–10 score is an experimental comparison of recorded hazards, driving complexity and weather. Higher values indicate fewer weighted signals. It has no statistical calibration to injury or crime probability. Do not use it to establish that a route is safe. Compare alternatives within a search because the factors can change with coverage.

Start at 10. For each input x, subtract 9 × weight / sum of weights × x / (x + scale). The scale is where half the maximum deduction applies. Display the result to one decimal. The breakdown also shows unrounded differences, and how far missing core inputs could move the score. That range describes sensitivity to missing inputs only.

| Input | Weight | Scale |
| --- | ---: | ---: |
| Seattle crash exposure | 3 | 10 |
| Southeast fatal crash exposure, in place of Seattle | 3 | 1 |
| Police offense exposure | 1 | 50 |
| NWS alert severity total | 2 | 1 |
| Arrival weather burden | 1.5 | 0.4 |
| Current adverse sample count if arrival forecast incomplete | 1 | 6 |
| Sampled mapped hazards | 1 | 2 |
| Junction and maneuver load per mile | 1.2 | 2 |
| Heading changes per mile | 0.6 | 3 |
| Fraction of distance at estimated 55+ mph | 0.5 | 0.5 |
| Fraction of forecast samples after dark | 0.6 | 0.5 |
| Unlit night samples as fraction of lighting-tagged samples | 0.7 | 0.25 |
| Fraction of mapped surfaces classified as loose or unpaved | 0.6 | 0.25 |
| Active Washington work zones within the regional bounds | 1 | 2 |

- Five core inputs cover crashes, offenses, alerts, weather and hazards. If one is unavailable for any alternative, every route gets half that input's maximum deduction. Optional factors enter only when available across all alternatives. If no inputs are usable, the app shows no score.
- Incident exposure blends 60% trip totals and 40% five-mile equivalents. Rates use a one-mile floor for short trips. Seattle serious or fatal crashes count twice. Each additional fatality beyond the first in a Southeast crash adds half a unit. Weather, year and lighting of past crashes provide context. Offense records do not indicate individual victimization risk.
- Alert severity uses 3 for extreme, 2 for severe, 1 for moderate or unknown and 0.5 for minor. Forecast burden blends 60% of the average with 40% of the peak across 12 samples. Each sample uses the largest of a weather-code indicator, visibility reduction below 3 km, gusts scaled from 20 to 50 mph, or half the precipitation probability. Thunderstorms and frozen conditions use 1, other precipitation and fog 0.5. These are heuristic scales.
- Junction load counts one quarter per mapped three-or-more-arm junction plus one each for five-or-more-arm junctions, left turns, ramps, forks, merges, sharp turns and U-turns. Bends use 25–70 degree heading changes over spans of at least 30 meters. Speed is estimated from distance and duration for segments with usable data covering at least 90% of the route. Posted limits are separate context.
- Road tags require exactly one mapped way matching two adjacent route nodes. Lighting and surface deductions require tags at 75% of samples. The weather timeline assumes immediate departure, no stops and no traffic delay. Unknown lighting stays unknown. Work-zone coverage is limited to Washington state roads, and nearby work may be on a different street.

## Saved places

Choose a suggestion for either endpoint, use your verified GPS position or run a route search to resolve a typed address. Open **Saved places**, choose the trip location, name it (for example **Home** or **Daily Eats**) and select **Save place**. The GPS option saves a fixed location when the panel opens.

Type a name in either trip field to preview it on the map. Matching ignores case and extra spaces. Prefixes suggest saved names locally. A full match takes precedence over online search. The panel also lets you start or end a trip at a bookmark or remove it. Choosing **Start here** stops GPS tracking.

Names, addresses and coordinates are stored in local browser storage for this site. People using the same browser profile can see them. Clearing site data removes them. Bookmark name matching is local. Previewing and routing still use mapping services.

## Finding businesses

Enter two or more characters in either field. Choose a suggested starting point or enable tracking to prioritize nearby destination branches. Zooming the map to a neighborhood also provides a search center when the other endpoint is unknown. Add a city or ZIP for a different area. Press Enter to accept the first match or use the arrow keys to choose a branch. Distances are straight-line estimates.

Use the nearby buttons or type coffee, gas, groceries, pharmacy, parking, hotel, hospital, ATM or EV charging. These category searches use Photon within 20 km of the center. The page holds up to 30 place queries in memory and sends partial names and the rounded search center to Photon. Listings depend on OpenStreetMap coverage.

## Planner shortcuts

- Select **Highest safety score within a time limit** to allow 5, 10 or 20 extra estimated minutes, or choose **Any**. The highest displayed score within that limit wins. Equal scores favor the faster trip. With no scores the fastest route is shown.
- Open **Compare side by side** and select a column heading to highlight the route and update directions. Expand each route for its weather, records and maneuver details.
- **Swap stops** reverses typed endpoints. Stop tracking first if using GPS. Select **Find routes** to calculate the return trip.
- Use the map's traffic button to toggle the overlay. **Show all routes** restores the trip view after zooming.

## Comparing routes

Change the preference before or after a search. Balanced minimizes 75% of the unrounded score penalty normalized to 0–1 plus 25% of estimated duration divided by the longest duration. Other count-based preferences divide each input by the largest value among alternatives, with zero contribution for all-zero inputs. History weights nearby crashes 3 and offenses 1. Weather weights severity-adjusted alerts 2 and forecast burden 1, falling back to current samples when needed. The maneuver option counts turns, merges, forks, ramps and roundabout entries. Traffic exposure and reporting differences remain unmeasured.

The combined history preference requires all route vertices inside the approximate Seattle or Atlanta reporting area. Missing coordinates are skipped. A city feed with no usable records, a truncated response or no usable record in the past 30 days for crashes or 7 days for offenses is excluded. Balanced uses the score coverage rules above. Single-source preferences require their stated data. Data availability does not measure statistical confidence.

## Project files

- `index.html`: page structure.
- `styles.css`: appearance and responsive layout.
- `drive.mjs` and `southeast.mjs` for road analysis, forecasts and regional records.
- `evidence.mjs`: local history, coverage checks and comparison weights.
- `comparison.mjs`: estimated time, distance and sampled hazard differences relative to the fastest route.
- `corridor.mjs`: local spatial matching for points and work-zone lines.
- `app.js`: map, route, location, and hazard logic.
- `server.py`: local website server and Census Geocoder and Washington work-zone connections.

For production, use services with appropriate traffic and verified safety data, review provider terms and privacy requirements, and avoid using this project as a substitute for navigation or emergency services.
