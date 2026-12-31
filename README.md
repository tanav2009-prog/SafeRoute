# SafeRoute

SafeRoute is a small driving-route explorer for U.S. addresses, built with plain HTML, CSS, and JavaScript. It displays OpenStreetMap routes on Google Maps, shows Google's live traffic layer, and can follow your device's location. Supported address country codes are the United States, American Samoa, Guam, Northern Mariana Islands, Puerto Rico, U.S. Minor Outlying Islands, and U.S. Virgin Islands, subject to provider coverage.

## Get started

1. Create a Google Maps Platform API key, enable the **Maps JavaScript API**, and enable billing if Google requires it. Restrict the key to your website's HTTP referrers and the Maps JavaScript API. See [Google's setup guide](https://developers.google.com/maps/documentation/javascript/get-api-key).
2. From this folder, run `python3 server.py`. The server listens only on your computer and provides the U.S. Census address lookup. A plain `python3 -m http.server` cannot provide that lookup.
3. Open `http://localhost:8000`, enter your browser-restricted key once, and select **Load map**. Your browser saves it locally for future visits to the same address. Use **Remove saved map key** under **Good to know** to remove or replace it. Browser storage can be read by scripts on this site and by someone with access to the browser; it does not make the key secret. Never commit it to the repository. `localhost` and `127.0.0.1` have separate browser storage.
4. Enter a U.S. start and destination, or use **Use my location**, then select **Find routes**. Allow location access if prompted. The starting field shows an approximate nearby mapped address, while routing uses the live GPS coordinates. Stop tracking to restore the previous typed starting point. Select a route to highlight it, and open **Turn-by-turn directions** to preview its steps. Use **Refresh routes** to request updated results.

Route distances are shown in miles, and short turn-by-turn distances are shown in feet.

No build step or package installation is needed. Geolocation requires localhost or HTTPS.

## How it works

- [Photon](https://photon.komoot.io/) offers U.S. starting-point and destination suggestions and reverse-geocodes GPS coordinates to a nearby mapped address. Address and location results without a supported country code are rejected; reverse-geocoding is approximate and may be unreliable near borders. Both trip endpoints must be in the U.S. or supported territories, but a returned driving route may cross an international border. For a house number and street without a city or ZIP, the app may offer street matches; select one to check the number with the [U.S. Census Geocoder](https://geocoding.geo.census.gov/). A street match alone does not confirm the house exists. Adding the city and two-letter state abbreviation or ZIP code can improve results. The Census Geocoder covers the U.S., Puerto Rico and U.S. Island Areas, not other countries; its coordinates are interpolated from address ranges and are approximate, so check the map. [Nominatim](https://nominatim.org/) finds addresses entered without a suggestion; if it cannot find the house number for a complete U.S. address, the app tries the Census Geocoder. The public [OSRM demo service](https://project-osrm.org/) returns driving routes and estimated times. OSRM's times **do not include live traffic**. Google displays a separate live traffic layer where available.
- [Overpass API](https://overpass.private.coffee/) queries OpenStreetMap's explicitly tagged `hazard` features near up to 12 evenly spaced samples of each route; for mapped ways and relations, the returned center point is used. The app compares counts only when the routes' counts differ. "Fewer mapped hazards" and "Balanced" are rough comparisons of those samples, **not safety ratings**. Missing, old, or incorrect map data, unsampled segments, crime, collisions, weather, lighting, and many other risks are not accounted for. A count of zero does not mean a route is safe. Use your judgment and follow road conditions.
- The balanced choice combines relative estimated driving time (50%) and sampled hazard count (50%). The fastest choice uses OSRM's time estimate. Alternative routes are not always available, and several labels may refer to the same route.
- While location tracking is active, your position updates on the map. After you request routes from your location, the app refreshes the route at most every two minutes when you have moved at least 100 meters and have a recent location fix. You can also refresh manually. Route and hazard data are not guaranteed to be real-time. Refreshing selects the fastest returned route again.

Partial starting and destination addresses and location coordinates are sent to Photon for suggestions or reverse geocoding. Complete U.S. addresses may be sent to the U.S. Census Bureau through the local server. Address searches, route coordinates, and sampled route coordinates are sent to the respective public services; Google receives map requests and the displayed location. Don't use sensitive locations. These public demonstration services have usage limits and may be unavailable; they are suitable for a school project, not production or emergency navigation. Review their usage policies before deploying. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

## Project files

- `index.html`: page structure.
- `styles.css`: appearance and responsive layout.
- `app.js`: map, route, location, and hazard logic.
- `server.py`: local website server and Census Geocoder connection.

For production, use services with appropriate traffic and verified safety data, review provider terms and privacy requirements, and avoid using this project as a substitute for navigation or emergency services.
