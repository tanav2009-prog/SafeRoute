# SafeRoute

SafeRoute is a beginner-friendly web app for comparing Google Maps route alternatives and following your location. It uses HTML, CSS and JavaScript with a small Node.js server; there is no framework or build step.

## Get started

1. Install [Node.js](https://nodejs.org/) 20.12 or newer.
2. In [Google Cloud Console](https://console.cloud.google.com/), create or select a project and enable billing.
3. Enable **Maps JavaScript API**, **Directions API**, and **Places API**. Enable **Geocoding API** if you add geocoding features.
4. Create a browser API key. Under **Application restrictions**, select **Websites** and add your exact development and production HTTP referrers (for example `http://localhost:3000/*`). Under **API restrictions**, allow only the APIs your application uses. Key restrictions and quotas help limit unauthorized use and costs.
5. Copy `.env.example` to `.env` and replace `your_browser_key_here` with your key. Do not commit `.env`.
6. Run `npm start` and open <http://localhost:3000>. For tests, run `npm test`.

The browser key is deliberately delivered to the browser to load Google Maps. It is not a secret: protect it with website and API restrictions rather than relying on `.env` to hide it. Requests may incur Google Maps charges. If the map fails, check billing, enabled APIs, restrictions and your browser's network connection. Google Maps' JavaScript Directions service and legacy Places Autocomplete are legacy Google APIs; check Google's current availability and migration guidance for your account.

## Using the app

Enter an origin and destination, choose a travel mode and select **Find my routes**. Google may return just one route, so multiple categories can point to the same route. Choose a category to highlight it and view the written directions. Toggle traffic on the map. Route information refreshes every two minutes while the page is visible; each refresh makes a billed Google request.

Choose **Use my location** and explicitly allow browser location permission to start tracking. The marker and accuracy circle update as your device reports a location. Use **Follow me** to pause or resume map following and **Stop location tracking** to stop watching and stop automatic refreshes for a location-based route. Location access requires HTTPS or localhost.

## Safety and privacy

**This is a demo, not a safety assessment or an emergency service.** No crime, lighting, incident, road-condition, or other real-world safety data is connected. The “Safest (demo)” option simply selects the route with the fewest navigation steps. “Balanced” gives equal weight to normalized travel time and number of steps. These are illustrative complexity heuristics, not safety scores; they can recommend a route that is less safe. Always check local conditions and use your own judgment. Safety is never guaranteed.

The server does not store location or route history. Your location stays in the browser until you request a route using it, at which point it is sent to Google Maps. The map, autocomplete, route requests, and traffic layer communicate with Google; see [Google's privacy policy](https://policies.google.com/privacy). Google Fonts may also receive your IP address. This app does not share trips, contact emergency services, or monitor whether you arrive.

## Project structure

```text
SafeRoute/
├── .env.example             # Example configuration (copy to .env)
├── package.json             # Run and test commands
├── server.js                # Small static server and browser-key configuration
├── public/
│   ├── index.html           # Page content and accessible controls
│   ├── style.css            # Responsive styling
│   ├── app.js               # Google Maps, route and location logic
│   ├── scoring.js           # Illustrative route-ranking logic
│   └── favicon.svg
└── test/
    └── scoring.test.js      # Tests using Node's built-in test runner
```

## Deployment

Deploy to a Node hosting provider that supports a long-running HTTP server. Set `VITE_GOOGLE_MAPS_API_KEY` and, if required, `PORT` as environment variables, start with `npm start`, configure HTTPS, and add your production domain to the key's allowed HTTP referrers. Review Google Maps quotas and billing before making the site public. This prototype has no user accounts, backend safety data, emergency alerts, offline navigation, or turn-by-turn navigation service.
