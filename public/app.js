/* global google, SafeRouteScoring */
const originInput = document.querySelector('#origin');
const destinationInput = document.querySelector('#destination');
const statusMessage = document.querySelector('#status');
const mapMessage = document.querySelector('#map-message');
const results = document.querySelector('#route-results');
const options = document.querySelector('#route-options');
const stepsList = document.querySelector('#steps');
const followButton = document.querySelector('#follow');

let map;
let directions;
let traffic;
let renderers = [];
let markers = [];
let currentResult;
let rankings;
let selected = 'fastest';
let latestLocation;
let locationMarker;
let accuracyCircle;
let watchId;
let following = false;
let useLocationAsOrigin = false;
let lastSearch;
let requestNumber = 0;

document.querySelector('#year').textContent = new Date().getFullYear();

function showStatus(message) {
  statusMessage.textContent = message;
}

function showMapError(message) {
  mapMessage.replaceChildren();
  const title = document.createElement('strong');
  title.textContent = 'Map unavailable';
  const text = document.createElement('p');
  text.textContent = message;
  mapMessage.append(title, text);
  mapMessage.hidden = false;
}

window.gm_authFailure = () => {
  showMapError('Check your Google Maps API key, billing, and HTTP referrer restrictions.');
  showStatus('Google Maps could not authenticate. Check your API configuration.');
};

async function loadMap() {
  try {
    const response = await fetch('/config');
    if (!response.ok) throw new Error('Configuration could not be loaded.');
    const { mapsKey } = await response.json();
    if (!mapsKey || mapsKey === 'your_browser_key_here') {
      showMapError('Add your Google Maps browser key to .env and restart the server.');
      return;
    }
    window.initializeSafeRoute = initializeMap;
    const script = document.createElement('script');
    const params = new URLSearchParams({ key: mapsKey, libraries: 'places', loading: 'async', callback: 'initializeSafeRoute' });
    script.src = `https://maps.googleapis.com/maps/api/js?${params}`;
    script.async = true;
    script.onerror = () => showMapError('The map could not load. Check your connection and try again.');
    document.head.append(script);
  } catch {
    showMapError('The map could not load. Check your connection and try again.');
  }
}

function initializeMap() {
  map = new google.maps.Map(document.querySelector('#map'), {
    center: { lat: 20, lng: 0 },
    zoom: 2,
    mapTypeControl: true,
    fullscreenControl: true,
    streetViewControl: false
  });
  directions = new google.maps.DirectionsService();
  traffic = new google.maps.TrafficLayer();
  traffic.setMap(map);
  try {
    for (const input of [originInput, destinationInput]) {
      const autocomplete = new google.maps.places.Autocomplete(input, { fields: ['formatted_address', 'name'] });
      autocomplete.addListener('place_changed', () => {
        const place = autocomplete.getPlace();
        input.value = place.formatted_address || place.name || input.value;
        if (input === originInput) useLocationAsOrigin = false;
      });
    }
  } catch {
    showStatus('Address suggestions are unavailable. You can still enter addresses manually.');
  }
  mapMessage.hidden = true;
}

document.querySelector('#traffic').addEventListener('change', event => {
  if (traffic) traffic.setMap(event.target.checked ? map : null);
});

originInput.addEventListener('input', () => { useLocationAsOrigin = false; });

document.querySelector('#use-location').addEventListener('click', () => {
  if (watchId !== undefined) {
    stopTracking();
    showStatus('Location tracking stopped.');
    return;
  }
  if (!map) return showStatus('The map must load before you can use your location.');
  if (!navigator.geolocation) return showStatus('Your browser does not support location services.');
  if (!window.confirm('Allow SafeRoute to follow your location? Your browser will ask for permission. Your location is sent to Google when you request a route. You can stop tracking at any time.')) return;
  showStatus('Waiting for location permission…');
  watchId = navigator.geolocation.watchPosition(position => {
    latestLocation = { lat: position.coords.latitude, lng: position.coords.longitude };
    if (!locationMarker) {
      locationMarker = new google.maps.Marker({ map, title: 'Your location' });
      accuracyCircle = new google.maps.Circle({
        map, strokeColor: '#187b70', strokeOpacity: 0.6, strokeWeight: 1,
        fillColor: '#45a99b', fillOpacity: 0.15
      });
    }
    locationMarker.setPosition(latestLocation);
    locationMarker.setIcon({
      path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
      fillColor: '#147f71', fillOpacity: 1, strokeColor: '#ffffff',
      strokeWeight: 2, scale: 6, rotation: position.coords.heading || 0
    });
    accuracyCircle.setCenter(latestLocation);
    accuracyCircle.setRadius(position.coords.accuracy);
    if (following) {
      map.panTo(latestLocation);
      if (map.getZoom() < 14) map.setZoom(15);
    }
    if (useLocationAsOrigin) showStatus('Location is updating. Enter a destination to find routes.');
  }, error => {
    const message = error.code === 1 ? 'Location permission was denied. Enter your starting point instead.' : 'Your location is unavailable. Try again or enter a starting point.';
    showStatus(message);
    if (error.code === 1) stopTracking();
  }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
  useLocationAsOrigin = true;
  originInput.value = 'My current location';
  following = true;
  updateFollowButton();
  document.querySelector('#use-location').textContent = '×  Stop location tracking';
});

function stopTracking() {
  if (watchId !== undefined) navigator.geolocation.clearWatch(watchId);
  watchId = undefined;
  following = false;
  useLocationAsOrigin = false;
  latestLocation = undefined;
  if (lastSearch?.locationOrigin) {
    lastSearch = undefined;
    requestNumber++;
  }
  if (locationMarker) locationMarker.setMap(null);
  if (accuracyCircle) accuracyCircle.setMap(null);
  locationMarker = undefined;
  accuracyCircle = undefined;
  if (originInput.value === 'My current location') originInput.value = '';
  const button = document.querySelector('#use-location');
  button.textContent = '◎  Use my location';
  updateFollowButton();
}

function updateFollowButton() {
  followButton.setAttribute('aria-pressed', String(following));
  followButton.textContent = following ? '◎ Following' : '◎ Follow me';
}

followButton.addEventListener('click', () => {
  if (watchId === undefined) return showStatus('Choose “Use my location” to start tracking first.');
  following = !following;
  updateFollowButton();
  if (following && latestLocation) map.panTo(latestLocation);
});

document.querySelector('#route-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!directions) return showStatus('The map is not ready. Check your API key and connection.');
  if (useLocationAsOrigin && !latestLocation) return showStatus('Waiting for your location. You can also enter a starting point.');
  lastSearch = {
    origin: useLocationAsOrigin ? latestLocation : originInput.value.trim(),
    destination: destinationInput.value.trim(),
    travelMode: document.querySelector('#mode').value,
    locationOrigin: useLocationAsOrigin
  };
  if (!lastSearch.origin || !lastSearch.destination) return showStatus('Enter a starting point and destination.');
  selected = 'fastest';
  findRoutes(false);
});

function findRoutes(refresh) {
  if (!lastSearch || !navigator.onLine) {
    if (lastSearch) showStatus('You are offline. Reconnect to update routes.');
    return;
  }
  const search = lastSearch;
  const requestId = ++requestNumber;
  if (!refresh) {
    showStatus('Finding routes…');
    results.hidden = true;
  }
  directions.route({
    origin: search.locationOrigin && latestLocation ? latestLocation : search.origin,
    destination: search.destination,
    travelMode: google.maps.TravelMode[search.travelMode],
    provideRouteAlternatives: true,
    ...(search.travelMode === 'DRIVING' ? { drivingOptions: { departureTime: new Date() } } : {})
  }, (result, status) => {
    if (requestId !== requestNumber) return;
    if (status !== 'OK' || !result || !result.routes.length) {
      const explanations = {
        ZERO_RESULTS: 'No routes found. Try different locations or another travel mode.',
        NOT_FOUND: 'A location could not be found. Try a more specific address.',
        OVER_QUERY_LIMIT: 'The Google Maps request limit was reached. Please try again later.',
        REQUEST_DENIED: 'Google Maps denied the request. Check API permissions and billing.'
      };
      showStatus(explanations[status] || 'Unable to find routes right now. Check your connection and try again.');
      return;
    }
    currentResult = result;
    rankings = SafeRouteScoring.rankRoutes(result.routes.map(route => ({
      seconds: route.legs.reduce((total, leg) => total + (leg.duration_in_traffic || leg.duration).value, 0),
      steps: route.legs.reduce((total, leg) => total + leg.steps.length, 0)
    })));
    drawRoutes(!refresh);
    showStatus(refresh ? 'Routes refreshed with the latest available information.' : 'Choose a route below. Traffic and route availability may change.');
    results.hidden = false;
  });
}

function drawRoutes(fitBounds) {
  renderers.forEach(renderer => renderer.setMap(null));
  markers.forEach(marker => marker.setMap(null));
  renderers = [];
  markers = [];
  options.replaceChildren();
  const names = { fastest: 'Fastest', safest: 'Safest (demo)', balanced: 'Balanced' };
  const colors = { fastest: '#397ec9', safest: '#208a70', balanced: '#dc8c38' };
  const selectedIndex = rankings[selected];
  // Draw each unique Google alternative once, including alternatives not picked by a category.
  currentResult.routes.forEach((route, index) => {
    const category = Object.keys(rankings).find(key => rankings[key] === index) || 'fastest';
    const active = index === selectedIndex;
    const renderer = new google.maps.DirectionsRenderer({
      map, directions: currentResult, routeIndex: index, suppressMarkers: true,
      preserveViewport: true, polylineOptions: {
        strokeColor: active ? colors[selected] : colors[category],
        strokeOpacity: active ? 0.95 : 0.35, strokeWeight: active ? 7 : 4,
        zIndex: active ? 10 : 1
      }
    });
    renderers.push(renderer);
  });
  for (const key of Object.keys(names)) {
    const route = currentResult.routes[rankings[key]];
    const leg = route.legs[0];
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `route-option ${selected === key ? 'selected' : ''}`;
    button.setAttribute('aria-pressed', String(selected === key));
    const label = document.createElement('strong');
    label.textContent = names[key];
    const detail = document.createElement('span');
    detail.textContent = `${(leg.duration_in_traffic || leg.duration).text} · ${leg.distance.text}`;
    button.append(label, detail);
    button.addEventListener('click', () => { selected = key; drawRoutes(true); });
    options.append(button);
  }
  const route = currentResult.routes[selectedIndex];
  const leg = route.legs[0];
  markers.push(new google.maps.Marker({ map, position: leg.start_location, label: 'A', title: 'Start' }));
  markers.push(new google.maps.Marker({ map, position: leg.end_location, label: 'B', title: 'Destination' }));
  if (fitBounds) map.fitBounds(route.bounds);
  stepsList.replaceChildren();
  for (const step of route.legs.flatMap(item => item.steps)) {
    const item = document.createElement('li');
    const text = new DOMParser().parseFromString(step.instructions, 'text/html').body.textContent;
    item.textContent = `${text} (${step.distance.text})`;
    stepsList.append(item);
  }
}

window.addEventListener('offline', () => showStatus('You are offline. Reconnect to load or update routes.'));
window.addEventListener('online', () => showStatus('Back online. You can update your route.'));
window.addEventListener('pagehide', () => {
  if (watchId !== undefined) navigator.geolocation.clearWatch(watchId);
});
setInterval(() => { if (lastSearch && !document.hidden) findRoutes(true); }, 120000);
loadMap();
