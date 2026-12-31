"use strict";

// These public services are intended for light, educational use.
const NOMINATIM = "https://nominatim.openstreetmap.org/search";
const PHOTON = "https://photon.komoot.io/api/";
const PHOTON_REVERSE = "https://photon.komoot.io/reverse";
const OSRM = "https://router.project-osrm.org/route/v1/driving/";
const OVERPASS = "https://overpass.private.coffee/api/interpreter";
const SEATTLE_CRIME = "https://data.seattle.gov/resource/tazs-3rd5.json";
const WEATHER = "https://api.open-meteo.com/v1/forecast";
const WEATHER_ALERTS = "https://api.weather.gov/alerts/active";
const US_COUNTRIES = new Set(["us", "as", "gu", "mp", "pr", "um", "vi"]);
const US_REGIONS = new Set("AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC AS GU MP PR UM VI".split(" "));
const US_REGION_NAMES = {
  "alabama": "AL", "alaska": "AK", "arizona": "AZ", "arkansas": "AR", "california": "CA",
  "colorado": "CO", "connecticut": "CT", "delaware": "DE", "florida": "FL", "georgia": "GA",
  "hawaii": "HI", "idaho": "ID", "illinois": "IL", "indiana": "IN", "iowa": "IA",
  "kansas": "KS", "kentucky": "KY", "louisiana": "LA", "maine": "ME", "maryland": "MD",
  "massachusetts": "MA", "michigan": "MI", "minnesota": "MN", "mississippi": "MS", "missouri": "MO",
  "montana": "MT", "nebraska": "NE", "nevada": "NV", "new hampshire": "NH", "new jersey": "NJ",
  "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", "ohio": "OH",
  "oklahoma": "OK", "oregon": "OR", "pennsylvania": "PA", "rhode island": "RI", "south carolina": "SC",
  "south dakota": "SD", "tennessee": "TN", "texas": "TX", "utah": "UT", "vermont": "VT",
  "virginia": "VA", "washington": "WA", "west virginia": "WV", "wisconsin": "WI", "wyoming": "WY",
  "district of columbia": "DC", "american samoa": "AS", "guam": "GU", "northern mariana islands": "MP",
  "puerto rico": "PR", "us minor outlying islands": "UM", "us virgin islands": "VI",
  "united states virgin islands": "VI",
};
const SAMPLE_COUNT = 12;
const SAMPLE_RADIUS = 150;
const REFRESH_INTERVAL = 2 * 60 * 1000;
const KEY_STORAGE = "saferoute-maps-key";

const $ = (id) => document.getElementById(id);
let map;
let mapsAuthFailed = false;
let pendingKey = "";
let positionMarker;
let position;
let watchId = null;
let trackingVersion = 0;
let previousOrigin = null;
let locationReady = false;
let locationLookupStarted = false;
let lastLocationLookup = null;
let routeLines = [];
let routeMarkers = [];
let currentRoutes = [];
let lastRoutePosition;
let lastRouteTime = 0;
let positionTime = 0;
let routeFromLocation = false;
let busy = false;
let tripVersion = 0;
let nextGeocodeTime = 0;
const geocodeCache = new Map();
let suggestionTimer;
let suggestionController;
let suggestionVersion = 0;
let lastSuggestionTime = 0;
let suggestionField = null;
let suggestions = [];
let activeSuggestion = -1;

function showMessage(text, isError = false) {
  $("message").textContent = text;
  $("message").classList.toggle("error", isError);
}

function loadMap(key) {
  if (document.getElementById("google-maps-script")) return;
  pendingKey = key;
  $("key-form").querySelector("button").disabled = true;
  showMessage("Loading Google Maps...");
  const script = document.createElement("script");
  script.id = "google-maps-script";
  script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&loading=async&callback=initializeMap`;
  script.async = true;
  script.onerror = () => {
    script.remove();
    $("key-form").querySelector("button").disabled = false;
    showMessage("Google Maps could not load. Check your connection and API key, or remove the saved key under Good to know.", true);
  };
  document.head.appendChild(script);
}

window.initializeMap = function () {
  map = new google.maps.Map($("map"), {
    center: { lat: 39.5, lng: -98.35 },
    zoom: 4,
    mapTypeControl: false,
    streetViewControl: false,
    fullscreenControl: true,
  });
  new google.maps.TrafficLayer().setMap(map);
  $("map-placeholder").hidden = true;
  $("map-placeholder").style.display = "none";
  let keySaved = true;
  if (pendingKey) {
    try {
      localStorage.setItem(KEY_STORAGE, pendingKey);
      sessionStorage.removeItem(KEY_STORAGE);
    } catch (error) {
      keySaved = false;
    }
    pendingKey = "";
    $("api-key").value = "";
  }
  $("remove-key").hidden = false;
  if (position) updatePositionMarker();
  showMessage(keySaved
    ? "Map ready. Enter your trip details to find routes."
    : "Map ready, but your browser could not save the key. You may need to enter it again.", !keySaved);
};

window.gm_authFailure = function () {
  mapsAuthFailed = true;
  map = null;
  localStorage.removeItem(KEY_STORAGE);
  sessionStorage.removeItem(KEY_STORAGE);
  pendingKey = "";
  $("remove-key").hidden = true;
  $("map-placeholder").hidden = false;
  $("map-placeholder").style.display = "grid";
  $("key-form").querySelector("button").disabled = false;
  showMessage("Google Maps rejected the API key. Check its restrictions, billing, and Maps JavaScript API settings, then enter a valid key.", true);
};

$("key-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const key = $("api-key").value.trim();
  if (!key) return;
  if (mapsAuthFailed) {
    sessionStorage.setItem(KEY_STORAGE, key);
    location.reload();
    return;
  }
  loadMap(key);
});
const savedKey = sessionStorage.getItem(KEY_STORAGE) || localStorage.getItem(KEY_STORAGE);
if (savedKey) {
  $("remove-key").hidden = false;
  loadMap(savedKey);
}

$("remove-key").addEventListener("click", () => {
  localStorage.removeItem(KEY_STORAGE);
  sessionStorage.removeItem(KEY_STORAGE);
  location.reload();
});

function updatePositionMarker() {
  if (!map || !position) return;
  if (!positionMarker) {
    positionMarker = new google.maps.Marker({ map, title: "Your current location" });
  }
  positionMarker.setPosition(position);
}

function stopTracking() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  trackingVersion++;
  watchId = null;
  position = null;
  locationReady = false;
  locationLookupStarted = false;
  lastLocationLookup = null;
  routeFromLocation = false;
  tripVersion++;
  if (currentRoutes.length) $("refresh-button").hidden = true;
  if (positionMarker) positionMarker.setMap(null);
  positionMarker = null;
  $("location-button").setAttribute("aria-pressed", "false");
  $("location-button").querySelector("span").textContent = "Use my location";
  $("tracking-status").textContent = "LOCATION OFF";
  $("origin").disabled = false;
  $("origin").placeholder = "Enter a U.S. starting point";
  if (previousOrigin) {
    $("origin").value = previousOrigin.value;
    $("origin-accuracy").textContent = previousOrigin.accuracy;
    previousOrigin = null;
  }
}

async function findLocationAddress(point) {
  if (lastLocationLookup && lastLocationLookup.point.lat === point.lat &&
      lastLocationLookup.point.lng === point.lng && Date.now() - lastLocationLookup.time < 60000) {
    return lastLocationLookup.label;
  }
  const params = new URLSearchParams({ lat: String(point.lat), lon: String(point.lng), radius: "1", limit: "1" });
  const data = await fetchJSON(`${PHOTON_REVERSE}?${params}`, {}, 10000);
  const feature = data.features?.[0];
  const country = String(feature?.properties?.countrycode || "").toLowerCase();
  const coordinates = feature?.geometry?.coordinates;
  if (!country || !Array.isArray(coordinates) || !Number.isFinite(coordinates[0]) ||
      !Number.isFinite(coordinates[1]) ||
      distanceMeters(point, { lat: coordinates[1], lng: coordinates[0] }) > 1000) {
    throw new Error("Could not verify your location. Enter a U.S. starting address instead.");
  }
  if (!US_COUNTRIES.has(country)) {
    throw new Error("SafeRoute currently supports U.S. locations only.");
  }
  const label = suggestionLabel(feature.properties);
  if (!label) throw new Error("Could not find an address near your location.");
  lastLocationLookup = { point, label, time: Date.now() };
  return label;
}

async function fillCurrentLocation(point, version) {
  try {
    const label = await findLocationAddress(point);
    if (version !== trackingVersion) return;
    $("origin").value = label;
    $("origin-accuracy").textContent = "Nearby mapped address; routes use your live GPS position.";
    locationReady = true;
    if (!busy) showMessage("Location found. Enter a U.S. destination and find routes.");
  } catch (error) {
    if (version !== trackingVersion) return;
    stopTracking();
    showMessage(`Location unavailable: ${error.message}`, true);
  }
}

$("location-button").addEventListener("click", () => {
  if (watchId !== null) {
    stopTracking();
    showMessage("Location tracking stopped.");
    return;
  }
  if (!navigator.geolocation) {
    showMessage("Location is not supported by this browser.", true);
    return;
  }
  tripVersion++;
  trackingVersion++;
  previousOrigin = { value: $("origin").value, accuracy: $("origin-accuracy").textContent };
  locationReady = false;
  locationLookupStarted = false;
  routeFromLocation = false;
  closeSuggestions();
  $("refresh-button").hidden = true;
  $("location-button").setAttribute("aria-pressed", "true");
  $("location-button").querySelector("span").textContent = "Stop using my location";
  $("tracking-status").textContent = "LOCATING...";
  $("origin").disabled = true;
  $("origin").value = "";
  $("origin").placeholder = "Finding your location...";
  $("origin-accuracy").textContent = "";
  showMessage("Waiting for your location. Please allow location access.");
  watchId = navigator.geolocation.watchPosition(
    (result) => {
      position = { lat: result.coords.latitude, lng: result.coords.longitude };
      positionTime = result.timestamp;
      $("tracking-status").textContent = "LOCATION ON";
      updatePositionMarker();
      if (!locationLookupStarted) {
        locationLookupStarted = true;
        fillCurrentLocation({ ...position }, trackingVersion);
      }
      refreshIfMoved();
    },
    (error) => {
      stopTracking();
      showMessage(`Location unavailable: ${error.message}`, true);
    },
    { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
  );
});

function refreshIfMoved() {
  if (routeFromLocation && position && lastRoutePosition && !busy &&
      Date.now() - positionTime < 30000 &&
      Date.now() - lastRouteTime >= REFRESH_INTERVAL &&
      distanceMeters(position, lastRoutePosition) >= 100) {
    findRoutes(true);
  }
}

setInterval(refreshIfMoved, 10000);

function distanceMeters(a, b) {
  const radians = Math.PI / 180;
  const lat = (b.lat - a.lat) * radians;
  const lng = (b.lng - a.lng) * radians;
  const h = Math.sin(lat / 2) ** 2 + Math.cos(a.lat * radians) *
    Math.cos(b.lat * radians) * Math.sin(lng / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

async function fetchJSON(url, options = {}, timeout = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (!response.ok) throw new Error(`Service returned HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

function closeSuggestions() {
  clearTimeout(suggestionTimer);
  if (suggestionController) suggestionController.abort();
  suggestionVersion++;
  suggestions = [];
  activeSuggestion = -1;
  if (suggestionField) {
    $(`${suggestionField}-suggestions`).replaceChildren();
    $(`${suggestionField}-suggestions`).hidden = true;
    $(suggestionField).setAttribute("aria-expanded", "false");
    $(suggestionField).removeAttribute("aria-activedescendant");
    $(`${suggestionField}-suggestion-status`).textContent = "";
    suggestionField = null;
  }
}

function suggestionLabel(properties) {
  const street = [properties.housenumber, properties.street].filter(Boolean).join(" ");
  const parts = [properties.name, street, properties.city || properties.locality,
    properties.state, properties.postcode, properties.country].filter(Boolean);
  return [...new Set(parts)].join(", ");
}

async function selectSuggestion(index) {
  let selected = suggestions[index];
  const field = suggestionField;
  if (!selected || !field) return;
  if (selected.needsHouseCheck) {
    closeSuggestions();
    suggestionField = field;
    const version = suggestionVersion;
    const controller = new AbortController();
    suggestionController = controller;
    const timeout = setTimeout(() => controller.abort(), 10000);
    $(`${field}-suggestion-status`).textContent = "Checking the house number with the U.S. Census...";
    try {
      const matches = await lookupCensus(selected.label, controller.signal);
      if (version !== suggestionVersion) return;
      if (!matches.length) {
        $(`${field}-suggestion-status`).textContent = "Could not confirm that house number on this street. Try a complete address with city and state or ZIP.";
        return;
      }
      selected = matches[0];
    } catch (error) {
      if (version === suggestionVersion) {
        $(`${field}-suggestion-status`).textContent = "Could not check the house number. Try again or enter a complete address.";
      }
      return;
    } finally {
      clearTimeout(timeout);
      if (suggestionController === controller) suggestionController = null;
    }
  }
  $(field).value = selected.label;
  geocodeCache.set(selected.label.toLowerCase(), selected.point);
  $(field).dispatchEvent(new Event("input", { bubbles: true }));
  closeSuggestions();
  $(`${field}-accuracy`).textContent = selected.point.approximate
    ? "Approximate Census location; check the map before traveling."
    : "";
  $(field).focus();
}

function setActiveSuggestion(index) {
  activeSuggestion = index;
  const options = $(`${suggestionField}-suggestions`).children;
  Array.from(options).forEach((option, i) => {
    option.setAttribute("aria-selected", String(i === index));
  });
  if (index >= 0) {
    $(suggestionField).setAttribute("aria-activedescendant", options[index].id);
    options[index].scrollIntoView({ block: "nearest" });
  } else {
    $(suggestionField).removeAttribute("aria-activedescendant");
  }
}

function houseAddressParts(address) {
  const match = address.match(/^\s*(\d+[a-z]?)\s+(.+)$/i);
  if (!match || !/[a-z]/i.test(match[2])) return null;
  const zip = match[2].match(/\b(\d{5})(?:-\d{4})?\b/)?.[1] || null;
  const stateMatch = match[2].match(/(?:^|[\s,])([a-z]{2})(?=\s*,?\s*(?:\d{5}(?:-\d{4})?)?\s*$)/i);
  const state = stateMatch?.[1].toUpperCase() || null;
  return {
    number: match[1].toLowerCase(),
    zip,
    state: US_REGIONS.has(state) ? state : null,
  };
}

function isCompleteUSAddress(address) {
  const parts = houseAddressParts(address);
  return Boolean(parts && (parts.zip || parts.state));
}

function containsCity(address, city) {
  const normalize = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const normalizedCity = normalize(city || "");
  return Boolean(normalizedCity && ` ${normalize(address)} `.includes(` ${normalizedCity} `));
}

function normalizeStreet(street) {
  const expansions = {
    st: "street", rd: "road", dr: "drive", ave: "avenue", blvd: "boulevard",
    ln: "lane", ct: "court", pl: "place", cir: "circle", hwy: "highway",
    n: "north", s: "south", e: "east", w: "west",
    nw: "northwest", ne: "northeast", sw: "southwest", se: "southeast",
  };
  return street.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/)
    .map((word) => expansions[word] || word).join(" ");
}

async function findStreetCandidates(query, requestedAddress, signal) {
  const street = query.replace(/^\s*\d+[a-z]?\s+/i, "").split(",")[0].trim();
  const normalized = normalizeStreet(street);
  if (normalized.length < 3) return [];
  const wait = Math.max(0, lastSuggestionTime + 1100 - Date.now());
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  if (signal.aborted) throw new Error("Address lookup cancelled.");
  lastSuggestionTime = Date.now();
  const params = new URLSearchParams({ q: street, limit: "30", layer: "street" });
  US_COUNTRIES.forEach((country) => params.append("countrycode", country.toUpperCase()));
  if (position) {
    params.set("lat", String(position.lat));
    params.set("lon", String(position.lng));
  }
  const response = await fetch(`${PHOTON}?${params}`, { signal });
  if (!response.ok) throw new Error(`Street lookup failed (HTTP ${response.status})`);
  const data = await response.json();
  if (!Array.isArray(data.features)) throw new Error("Invalid street lookup response.");
  const seen = new Set();
  return data.features.flatMap((feature) => {
    const properties = feature.properties || {};
    const name = properties.name;
    const city = properties.city || properties.locality;
    const regionName = String(properties.state || "").trim();
    const region = US_REGIONS.has(regionName.toUpperCase())
      ? regionName.toUpperCase()
      : US_REGION_NAMES[regionName.toLowerCase()];
    if (!name || !city || !region ||
        !US_COUNTRIES.has(String(properties.countrycode || "").toLowerCase()) ||
        !normalizeStreet(name).startsWith(normalized)) return [];
    const label = `${requestedAddress.number} ${name}, ${city}, ${region}`;
    const key = label.toLowerCase();
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ label, needsHouseCheck: true }];
  }).slice(0, 5);
}

async function lookupCensus(address, signal) {
  const parts = houseAddressParts(address);
  if (!parts || (!parts.zip && !parts.state)) {
    throw new Error("Include a house number, street, and city and state or ZIP code.");
  }
  const response = await fetch("/api/census", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address }),
    signal,
  });
  if (!response.ok) throw new Error(`Census lookup failed (HTTP ${response.status})`);
  const data = await response.json();
  if (!Array.isArray(data.matches)) throw new Error("Invalid Census response");
  return data.matches.flatMap((match) => {
    const matchedNumber = match.matchedAddress?.match(/^\s*(\d+[a-z]?)/i)?.[1]?.toLowerCase();
    const state = String(match.addressComponents?.state || "").toUpperCase();
    if (parts.number !== matchedNumber || (parts.zip && match.addressComponents?.zip !== parts.zip) ||
        !US_REGIONS.has(state) || (parts.state && parts.state !== state) ||
        (!parts.zip && !containsCity(address, match.addressComponents?.city)) ||
        !Number.isFinite(match.coordinates?.x) || !Number.isFinite(match.coordinates?.y)) return [];
    return [{
      label: match.matchedAddress,
      point: { lat: match.coordinates.y, lng: match.coordinates.x, approximate: true },
    }];
  });
}

async function loadSuggestions(field, query, version) {
  if (version !== suggestionVersion) return;
  const controller = new AbortController();
  suggestionController = controller;
  lastSuggestionTime = Date.now();
  const timeout = setTimeout(() => controller.abort(), 10000);
  $(`${field}-suggestion-status`).textContent = "Looking up addresses...";
  try {
    const params = new URLSearchParams({ q: query, limit: "5" });
    US_COUNTRIES.forEach((country) => params.append("countrycode", country.toUpperCase()));
    const photonRequest = fetch(`${PHOTON}?${params}`, { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error(`Photon lookup failed (HTTP ${response.status})`);
      const data = await response.json();
      if (!Array.isArray(data.features)) throw new Error("Invalid Photon response");
      return data.features;
    });
    const censusRequest = isCompleteUSAddress(query)
      ? lookupCensus(query, controller.signal)
      : Promise.resolve([]);
    const [photon, census] = await Promise.allSettled([photonRequest, censusRequest]);
    if (version !== suggestionVersion) return;
    const seen = new Set();
    const requestedAddress = houseAddressParts(query);
    const photonSuggestions = photon.status === "fulfilled" ? photon.value.flatMap((feature) => {
      const coordinates = feature.geometry?.coordinates;
      const label = suggestionLabel(feature.properties || {});
      if (!label || seen.has(label) || !Array.isArray(coordinates) ||
          !US_COUNTRIES.has(String(feature.properties?.countrycode || "").toLowerCase()) ||
          !Number.isFinite(coordinates[0]) || !Number.isFinite(coordinates[1])) return [];
      const houseNumber = String(feature.properties?.housenumber || "").toLowerCase();
      if (requestedAddress && houseNumber !== requestedAddress.number) return [];
      if (requestedAddress?.zip && feature.properties?.postcode !== requestedAddress.zip) return [];
      if (requestedAddress?.state && !requestedAddress.zip &&
          !containsCity(query, feature.properties?.city || feature.properties?.locality)) return [];
      seen.add(label);
      const exactHouse = requestedAddress &&
        (!requestedAddress.zip || feature.properties?.postcode === requestedAddress.zip);
      return [{ label, point: { lat: coordinates[1], lng: coordinates[0] }, exactHouse }];
    }) : [];
    suggestions = [
      ...photonSuggestions.filter((item) => item.exactHouse),
      ...(census.status === "fulfilled" ? census.value : []),
      ...photonSuggestions.filter((item) => !item.exactHouse),
    ].slice(0, 5);
    if (!suggestions.length && requestedAddress && !isCompleteUSAddress(query) &&
        photon.status === "fulfilled") {
      suggestions = await findStreetCandidates(query, requestedAddress, controller.signal);
      if (version !== suggestionVersion) return;
    }
    const list = $(`${field}-suggestions`);
    suggestions.forEach((suggestion, index) => {
      const option = document.createElement("li");
      option.id = `${field}-option-${index}`;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", "false");
      option.textContent = suggestion.needsHouseCheck
        ? `${suggestion.label} (street match · check house number)`
        : suggestion.point.approximate ? `${suggestion.label} (approximate · U.S. Census)` : suggestion.label;
      option.addEventListener("pointerdown", (event) => event.preventDefault());
      option.addEventListener("click", () => selectSuggestion(index));
      list.append(option);
    });
    list.hidden = suggestions.length === 0;
    $(field).setAttribute("aria-expanded", String(suggestions.length > 0));
    const unavailable = photon.status === "rejected" || census.status === "rejected";
    $(`${field}-suggestion-status`).textContent = suggestions.length
      ? `${suggestions.length} suggestions available. Use the arrow keys to select.${suggestions[0].needsHouseCheck ? " Select a street to check the house number." : ""}${unavailable ? " Some address services are unavailable." : ""}`
      : unavailable ? "Some address services are unavailable. You can still enter the full address."
        : requestedAddress && !isCompleteUSAddress(query)
          ? "Add a city and state abbreviation or ZIP code to find this house number."
          : "No U.S. suggestions found. Check the house number and address.";
  } catch (error) {
    if (version === suggestionVersion) {
      $(`${field}-suggestion-status`).textContent = "Address suggestions unavailable. You can still enter the full address.";
    }
  } finally {
    clearTimeout(timeout);
    if (suggestionController === controller) suggestionController = null;
  }
}

["origin", "destination"].forEach((field) => {
  const input = $(field);
  input.addEventListener("input", () => {
    closeSuggestions();
    $(`${field}-accuracy`).textContent = "";
    const query = input.value.trim();
    if (!query || input.disabled) return;
    suggestionField = field;
    if (/^\d+[a-z]?$/i.test(query)) {
      $(`${field}-suggestion-status`).textContent = "Add a street, city and state abbreviation or ZIP code to find a house number.";
      return;
    }
    if (query.length < 3) return;
    const version = suggestionVersion;
    const wait = Math.max(600, lastSuggestionTime + 1100 - Date.now());
    suggestionTimer = setTimeout(() => loadSuggestions(field, query, version), wait);
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeSuggestions();
    } else if (suggestionField === field && suggestions.length &&
        (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      const change = event.key === "ArrowDown" ? 1 : -1;
      const index = activeSuggestion < 0
        ? (change > 0 ? 0 : suggestions.length - 1)
        : (activeSuggestion + change + suggestions.length) % suggestions.length;
      setActiveSuggestion(index);
    } else if (event.key === "Enter" && suggestionField === field && activeSuggestion >= 0) {
      event.preventDefault();
      selectSuggestion(activeSuggestion);
    }
  });
  input.addEventListener("blur", () => {
    if (suggestionField === field) closeSuggestions();
  });
});

async function geocode(address) {
  const key = address.trim().toLowerCase();
  if (geocodeCache.has(key)) return geocodeCache.get(key);
  const wait = Math.max(0, nextGeocodeTime - Date.now());
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  nextGeocodeTime = Date.now() + 1100;
  const params = new URLSearchParams({ q: address, format: "jsonv2", limit: "1", addressdetails: "1" });
  const results = await fetchJSON(`${NOMINATIM}?${params}`);
  if (!Array.isArray(results)) throw new Error("Address lookup returned invalid data.");
  const country = String(results[0]?.address?.country_code || "").toLowerCase();
  if (country && !US_COUNTRIES.has(country)) {
    throw new Error("SafeRoute currently supports U.S. addresses only.");
  }
  const parts = houseAddressParts(address);
  const resultAddress = results[0]?.address;
  const region = String(resultAddress?.["ISO3166-2-lvl4"] || "").toUpperCase().replace(/^US-/, "");
  const exactHouse = !parts || (
    String(resultAddress?.house_number || "").toLowerCase() === parts.number &&
    (!parts.zip || String(resultAddress?.postcode || "").slice(0, 5) === parts.zip) &&
    (!parts.state || parts.state === region) &&
    (parts.zip || !parts.state || containsCity(address, resultAddress?.city || resultAddress?.town || resultAddress?.village))
  );
  if (isCompleteUSAddress(address) && (!results.length || !exactHouse)) {
    const matches = await lookupCensus(address);
    if (matches.length) {
      geocodeCache.set(key, matches[0].point);
      return matches[0].point;
    }
  }
  if (!results.length || !exactHouse) throw new Error("House number or U.S. address not found. Include the city and state or ZIP code.");
  if (!country) throw new Error("Could not verify that the address is in the U.S.");
  const point = { lat: Number(results[0].lat), lng: Number(results[0].lon) };
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) {
    throw new Error("The address service returned invalid coordinates.");
  }
  geocodeCache.set(key, point);
  return point;
}

// Sample by distance, not by the number of points in the route geometry.
function sampleRoute(coordinates) {
  const points = coordinates.map(([lng, lat]) => ({ lat, lng }));
  const distances = [0];
  for (let i = 1; i < points.length; i++) {
    distances.push(distances[i - 1] + distanceMeters(points[i - 1], points[i]));
  }
  const samples = [];
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const target = distances[distances.length - 1] * i / (SAMPLE_COUNT - 1);
    let index = distances.findIndex((value) => value >= target);
    if (index < 0) index = points.length - 1;
    if (index === 0 || distances[index] === distances[index - 1]) {
      samples.push(points[index]);
    } else {
      const ratio = (target - distances[index - 1]) / (distances[index] - distances[index - 1]);
      samples.push({
        lat: points[index - 1].lat + ratio * (points[index].lat - points[index - 1].lat),
        lng: points[index - 1].lng + ratio * (points[index].lng - points[index - 1].lng),
      });
    }
  }
  return samples;
}

async function getHazardCounts(routes) {
  const samples = routes.map((route) => sampleRoute(route.geometry.coordinates));
  const queries = samples.flat().map((point) =>
    `nwr(around:${SAMPLE_RADIUS},${point.lat.toFixed(5)},${point.lng.toFixed(5)})["hazard"];`,
  );
  const query = `[out:json][timeout:20];(${queries.join("")});out center;`;
  const data = await fetchJSON(`${OVERPASS}?${new URLSearchParams({ data: query })}`, {}, 30000);
  if (!Array.isArray(data.elements) || data.remark) {
    throw new Error(data.remark || "Invalid hazard data");
  }
  return samples.map((routeSamples) => data.elements.filter((element) => {
    const point = element.type === "node" ? element : element.center;
    return point && Number.isFinite(point.lat) && Number.isFinite(point.lon) &&
      routeSamples.some((sample) => distanceMeters(sample, { lat: point.lat, lng: point.lon }) <= SAMPLE_RADIUS);
  }).length);
}

function chooseLabels(routes, counts) {
  const fastest = routes.reduce((best, route, index) =>
    route.duration < routes[best].duration ? index : best, 0);
  const labels = routes.map(() => []);
  labels[fastest].push("Fastest");
  if (counts && Math.max(...counts) > Math.min(...counts)) {
    const fewest = counts.reduce((best, count, index) =>
      count < counts[best] || (count === counts[best] && routes[index].duration < routes[best].duration) ? index : best, 0);
    labels[fewest].push("Fewer mapped hazards");
  }
  return labels;
}

function distanceToSegment(point, a, b) {
  const scale = Math.cos(point.lat * Math.PI / 180);
  const ax = (a[0] - point.lng) * scale, ay = a[1] - point.lat;
  const bx = (b[0] - point.lng) * scale, by = b[1] - point.lat;
  const dx = bx - ax, dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy) * 111195;
}

function nearSamples(samples, geometry) {
  if (!geometry || !Array.isArray(geometry.coordinates)) return false;
  const lines = geometry.type === "Point" ? [[geometry.coordinates]]
    : geometry.type === "LineString" ? [geometry.coordinates]
      : geometry.type === "MultiLineString" ? geometry.coordinates : [];
  return lines.some((line) => Array.isArray(line) && line.some((point, index) => {
    if (!Array.isArray(point) || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) return false;
    const previous = line[index - 1];
    return samples.some((sample) => index && Array.isArray(previous) &&
      Number.isFinite(previous[0]) && Number.isFinite(previous[1])
      ? distanceToSegment(sample, previous, point) <= SAMPLE_RADIUS
      : distanceMeters(sample, { lng: point[0], lat: point[1] }) <= SAMPLE_RADIUS);
  }));
}

async function loadRouteData(routes) {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 19);
  const query = new URLSearchParams({
    "$select": "offense_date,offense_category,latitude,longitude",
    "$where": `offense_date >= "${since}"`,
    "$order": "offense_date DESC",
    "$limit": "10001",
  });
  const samples = routes.map((route) => sampleRoute(route.geometry.coordinates));
  const points = samples.flat();
  const weatherQuery = new URLSearchParams({
    latitude: points.map((point) => point.lat.toFixed(5)).join(","),
    longitude: points.map((point) => point.lng.toFixed(5)).join(","),
    current: "temperature_2m,weather_code,wind_speed_10m",
    temperature_unit: "fahrenheit",
    wind_speed_unit: "mph",
    timezone: "GMT",
  });
  const alertPoints = samples.map((routeSamples) =>
    [routeSamples[0], routeSamples[Math.floor(routeSamples.length / 2)], routeSamples[routeSamples.length - 1]]);
  const alertRequests = new Map();
  alertPoints.flat().forEach((point) => {
    const key = `${point.lat.toFixed(4)},${point.lng.toFixed(4)}`;
    if (!alertRequests.has(key)) {
      const params = new URLSearchParams({ point: key });
      alertRequests.set(key, fetchJSON(`${WEATHER_ALERTS}?${params}`, {}, 20000));
    }
  });
  const [sources, alerts] = await Promise.all([
    Promise.allSettled([
      fetchJSON("/api/work-zones", {}, 20000),
      fetchJSON(`${SEATTLE_CRIME}?${query}`, {}, 20000),
      fetchJSON(`${WEATHER}?${weatherQuery}`, {}, 20000),
    ]),
    Promise.allSettled([...alertRequests.values()]),
  ]);
  const [workZones, crime, weather] = sources;
  const alertResults = new Map([...alertRequests.keys()].map((key, index) => [key, alerts[index]]));
  return { workZones, crime, since: since.slice(0, 10), weather, alertPoints, alertResults };
}

function weatherDescription(code) {
  const descriptions = {
    0: "clear", 1: "mainly clear", 2: "partly cloudy", 3: "overcast",
    45: "fog", 48: "freezing fog", 51: "light drizzle", 53: "drizzle", 55: "heavy drizzle",
    56: "freezing drizzle", 57: "freezing drizzle", 61: "light rain", 63: "rain", 65: "heavy rain",
    66: "freezing rain", 67: "heavy freezing rain", 71: "light snow", 73: "snow", 75: "heavy snow",
    77: "snow grains", 80: "light rain showers", 81: "rain showers", 82: "heavy rain showers",
    85: "snow showers", 86: "heavy snow showers", 95: "thunderstorm",
    96: "thunderstorm with hail", 97: "heavy thunderstorm", 99: "thunderstorm with heavy hail",
  };
  return descriptions[code] || null;
}

function weatherLines(data, index) {
  const lines = [];
  const weather = data.weather.status === "fulfilled" && Array.isArray(data.weather.value)
    ? data.weather.value.slice(index * SAMPLE_COUNT, (index + 1) * SAMPLE_COUNT) : [];
  const valid = weather.filter((entry) => {
    const current = entry?.current;
    const time = Date.parse(`${current?.time}Z`);
    return Number.isFinite(time) && Date.now() - time < 60 * 60 * 1000 &&
      time <= Date.now() + 15 * 60 * 1000 && weatherDescription(current.weather_code) &&
      Number.isFinite(current.temperature_2m) && Number.isFinite(current.wind_speed_10m);
  });
  if (valid.length) {
    const descriptions = [...new Set(valid.map((entry) => weatherDescription(entry.current.weather_code)))];
    const temperatures = valid.map((entry) => entry.current.temperature_2m);
    const wind = Math.max(...valid.map((entry) => entry.current.wind_speed_10m));
    const oldest = Math.min(...valid.map((entry) => Date.parse(`${entry.current.time}Z`)));
    lines.push(`Current weather estimates at ${valid.length}/${SAMPLE_COUNT} samples: ${descriptions.join(", ")}; ${Math.round(Math.min(...temperatures))}–${Math.round(Math.max(...temperatures))} °F; wind up to ${Math.round(wind)} mph. Oldest estimate: ${new Date(oldest).toLocaleString()}.`);
  } else {
    lines.push("Current weather estimates: unavailable or stale.");
  }
  const results = data.alertPoints[index].map((point) =>
    data.alertResults.get(`${point.lat.toFixed(4)},${point.lng.toFixed(4)}`));
  const available = results.filter((result) =>
    result?.status === "fulfilled" && Array.isArray(result.value?.features));
  const alerts = new Map();
  available.forEach((result) => result.value.features.forEach((feature) => {
    const properties = feature.properties || {};
    if (properties.event) alerts.set(feature.id || properties.id || `${properties.event}:${properties.expires}`, properties);
  }));
  const descriptions = [...alerts.values()].slice(0, 4).map((alert) =>
    `${alert.event}${alert.expires && Number.isFinite(Date.parse(alert.expires)) ? ` (expires ${new Date(alert.expires).toLocaleString()})` : ""}`);
  lines.push(available.length
    ? `NWS alerts at start, midpoint and end: ${alerts.size}${descriptions.length ? ` — ${descriptions.join("; ")}` : ""}${available.length < 3 ? ` (${3 - available.length} point checks unavailable)` : ""}.`
    : "NWS weather alerts: unavailable at all checked points.");
  return lines;
}

function routeDataLines(route, data, index) {
  const samples = sampleRoute(route.geometry.coordinates);
  const nearWashington = samples.some((point) =>
    point.lat >= 45.5 && point.lat <= 49.1 && point.lng >= -125 && point.lng <= -116.8);
  const nearSeattle = samples.some((point) =>
    point.lat >= 47.48 && point.lat <= 47.75 && point.lng >= -122.46 && point.lng <= -122.22);
  const lines = [];
  if (!nearWashington) {
    lines.push("WA work zones: unavailable near these samples (Washington only).");
  } else if (data.workZones.status === "fulfilled" && Array.isArray(data.workZones.value.features)) {
    const feed = data.workZones.value;
    const updated = Date.parse(feed.feed_info?.update_date);
    if (Number.isFinite(updated) && Date.now() - updated < 48 * 60 * 60 * 1000 && updated <= Date.now() + 300000) {
      const active = feed.features.filter((feature) =>
        feature.properties?.event_status === "active" && nearSamples(samples, feature.geometry));
      const descriptions = active.slice(0, 3).map((feature) =>
        feature.properties?.core_details?.description || "No description provided");
      lines.push(`WA state work zones near samples: ${active.length}${descriptions.length ? ` — ${descriptions.join("; ")}` : ""}. Feed updated ${new Date(updated).toLocaleString()}.`);
    } else {
      lines.push("WA work zones: unavailable (feed timestamp missing or stale).");
    }
  } else {
    lines.push("WA work zones: unavailable.");
  }
  if (!nearSeattle) {
    lines.push("Seattle police reports: unavailable near these samples (Seattle only).");
  } else if (data.crime.status === "fulfilled" && Array.isArray(data.crime.value)) {
    const incidents = data.crime.value;
    const matches = incidents.filter((incident) => {
      const lat = Number(incident.latitude), lng = Number(incident.longitude);
      return incident.latitude && incident.longitude && Number.isFinite(lat) && Number.isFinite(lng) &&
        samples.some((sample) => distanceMeters(sample, { lat, lng }) <= SAMPLE_RADIUS);
    });
    const categories = new Map();
    matches.forEach((incident) => {
      const category = incident.offense_category || "Unspecified category";
      categories.set(category, (categories.get(category) || 0) + 1);
    });
    const summary = [...categories.entries()].sort((a, b) => b[1] - a[1])
      .slice(0, 3).map(([category, count]) => `${category}: ${count}`).join("; ");
    lines.push(`Seattle police offense records near samples since ${data.since}: ${matches.length}${incidents.length >= 10001 ? " (partial: result limit reached)" : ""}${summary ? ` — ${summary}` : ""}. Coverage of this route is not verified.`);
  } else {
    lines.push("Seattle police reports: unavailable.");
  }
  lines.push("Crash history: unavailable.");
  lines.push(...weatherLines(data, index));
  return lines;
}

function drawRoutes(routes) {
  routeLines.forEach((line) => line.setMap(null));
  routeMarkers.forEach((marker) => marker.setMap(null));
  const bounds = new google.maps.LatLngBounds();
  routeLines = routes.map((route, index) => {
    const path = route.geometry.coordinates.map(([lng, lat]) => ({ lat, lng }));
    path.forEach((point) => bounds.extend(point));
    const line = new google.maps.Polyline({ path, map, clickable: true });
    line.addListener("click", () => selectRoute(index));
    return line;
  });
  const firstPath = routes[0].geometry.coordinates;
  routeMarkers = [firstPath[0], firstPath[firstPath.length - 1]].map(([lng, lat], index) =>
    new google.maps.Marker({
      map,
      position: { lat, lng },
      label: index === 0 ? "A" : "B",
      title: index === 0 ? "Route start" : "Route destination",
    }));
  map.fitBounds(bounds, 60);
  selectRoute(routes.reduce((best, route, index) =>
    route.duration < routes[best].duration ? index : best, 0));
}

function selectRoute(index) {
  routeLines.forEach((line, i) => line.setOptions({
    strokeColor: i === index ? "#2e7252" : "#91aca0",
    strokeOpacity: i === index ? 0.95 : 0.7,
    strokeWeight: i === index ? 6 : 4,
    zIndex: i === index ? 2 : 1,
  }));
  document.querySelectorAll(".route-card").forEach((card, i) => {
    card.classList.toggle("selected", i === index);
    card.setAttribute("aria-pressed", String(i === index));
  });
  renderDirections(currentRoutes[index]);
}

function stepInstruction(step) {
  const maneuver = step.maneuver || {};
  const road = step.name || step.ref;
  const onto = road ? ` onto ${road}` : "";
  const modifier = maneuver.modifier || "";
  switch (maneuver.type) {
    case "depart": return road ? `Start on ${road}` : "Start driving";
    case "arrive": return "Arrive at your destination";
    case "turn":
    case "end of road": return `Turn ${modifier || "as indicated"}${onto}`;
    case "new name":
    case "continue": return `Continue${onto}`;
    case "merge": return `Merge${modifier ? ` ${modifier}` : ""}${onto}`;
    case "on ramp": return `Take the ramp${onto}`;
    case "off ramp": return `Take the exit${onto}`;
    case "fork": return `Keep ${modifier || "as indicated"}${onto}`;
    case "roundabout":
    case "rotary": return `At the roundabout, take ${maneuver.exit ? `exit ${maneuver.exit}` : "the indicated exit"}${onto}`;
    case "exit roundabout":
    case "exit rotary": return `Exit the roundabout${onto}`;
    case "roundabout turn": return `At the roundabout, turn ${modifier || "as indicated"}${onto}`;
    case "notification": return road ? `Continue on ${road}` : "Continue as indicated";
    default: return road ? `Continue on ${road}` : "Continue as indicated";
  }
}

function renderDirections(route) {
  const list = $("steps");
  list.replaceChildren();
  const steps = route.legs?.flatMap((leg) => leg.steps || []) || [];
  $("directions").hidden = !steps.length;
  steps.forEach((step) => {
    const item = document.createElement("li");
    const instruction = document.createElement("span");
    instruction.textContent = stepInstruction(step);
    item.append(instruction);
    if (Number.isFinite(step.distance) && step.distance > 0) {
      const distance = document.createElement("span");
      distance.className = "step-distance";
      distance.textContent = step.distance < 160.9344
        ? `${Math.round(step.distance * 3.28084)} ft`
        : `${(step.distance / 1609.344).toFixed(1)} mi`;
      item.append(distance);
    }
    list.append(item);
  });
}

function renderRoutes(routes, counts, routeData) {
  const labels = chooseLabels(routes, counts);
  const list = $("route-list");
  list.replaceChildren();
  $("results-empty").hidden = true;
  routes.forEach((route, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "route-card";
    const top = document.createElement("div");
    top.className = "route-card-top";
    const title = document.createElement("strong");
    title.textContent = `Route ${index + 1}`;
    const badge = document.createElement("span");
    badge.className = "route-badge";
    badge.textContent = labels[index].join(" · ") || "Alternative";
    top.append(title, badge);
    const bottom = document.createElement("div");
    bottom.className = "route-card-bottom";
    const details = document.createElement("span");
    details.textContent = `${Math.max(1, Math.round(route.duration / 60))} min · ${(route.distance / 1609.344).toFixed(1)} mi`;
    const hazards = document.createElement("span");
    hazards.textContent = counts ? `${counts[index]} sampled ${counts[index] === 1 ? "hazard" : "hazards"}` : "Hazards unavailable";
    bottom.append(details, hazards);
    button.append(top, bottom);
    if (routeData) {
      const evidence = document.createElement("div");
      evidence.className = "route-data";
      routeDataLines(route, routeData, index).forEach((text) => {
        const line = document.createElement("div");
        line.textContent = text;
        evidence.append(line);
      });
      button.append(evidence);
    }
    button.addEventListener("click", () => selectRoute(index));
    list.append(button);
  });
  const note = $("results-note");
  note.hidden = false;
  note.textContent = counts
    ? Math.max(...counts) > Math.min(...counts)
      ? "Counts cover only 12 sampled points per route. Fewer mapped hazards does not mean safer; data may be missing. Estimates exclude live traffic."
      : "Sampled hazard counts do not distinguish these routes. This is not evidence that any route is safe, so safety comparisons are unavailable. Estimates exclude live traffic."
    : "Hazard data could not be loaded; safety comparisons are unavailable. Estimates exclude live traffic.";
  if (routeData) {
    note.textContent += " Work zones and police records are checked only near the same 12 samples (within about 500 feet), not the entire route. Work zones cover Washington state roads; police reports cover Seattle only, not the rest of the route. Reports can be delayed, incomplete, or imprecise. No records does not mean safe, and the routing service may not avoid closures.";
    note.textContent += " Weather is a current model estimate at sampled points, not a forecast for your arrival time. NWS alerts are checked only at three points and may miss flooding or other hazards between them. Conditions and alerts can change; refresh and consult official sources before traveling.";
  }
  $("refresh-button").hidden = false;
  drawRoutes(routes);
}

async function findRoutes(isRefresh = false) {
  if (busy) return;
  if (!map) {
    showMessage("Load Google Maps before finding routes.", true);
    return;
  }
  const useLocation = watchId !== null;
  if (useLocation && !position) {
    showMessage("Your location is not available yet.", true);
    return;
  }
  if (useLocation && !locationReady) {
    showMessage("Verifying your location. Please wait.");
    return;
  }
  const originText = $("origin").value.trim();
  const destinationText = $("destination").value.trim();
  if ((!useLocation && !originText) || !destinationText) {
    showMessage("Enter both a starting point and a destination.", true);
    return;
  }
  busy = true;
  $("find-button").disabled = true;
  $("refresh-button").disabled = true;
  if (isRefresh) lastRouteTime = Date.now();
  showMessage(isRefresh ? "Refreshing your route..." : "Finding routes...");
  const start = useLocation ? { ...position } : null;
  const requestVersion = tripVersion;
  try {
    if (start) await findLocationAddress(start);
    const origin = start || await geocode(originText);
    const destination = await geocode(destinationText);
    const coordinates = `${origin.lng},${origin.lat};${destination.lng},${destination.lat}`;
    const data = await fetchJSON(`${OSRM}${coordinates}?alternatives=true&overview=full&geometries=geojson&steps=true`);
    if (data.code !== "Ok" || !Array.isArray(data.routes) || !data.routes.length) {
      throw new Error(data.message || "No driving routes were found.");
    }
    const routes = data.routes.filter((route) => Number.isFinite(route.duration) &&
      Number.isFinite(route.distance) && Array.isArray(route.geometry?.coordinates) &&
      route.geometry.coordinates.length >= 2 &&
      route.geometry.coordinates.every((point) => Array.isArray(point) && point.length >= 2 &&
        Number.isFinite(point[0]) && Number.isFinite(point[1])));
    if (!routes.length) throw new Error("The route service returned invalid route data.");
    showMessage("Routes found. Checking sampled OpenStreetMap hazards...");
    let counts = null;
    let hazardError = "";
    try {
      counts = await getHazardCounts(routes);
    } catch (error) {
      hazardError = error.name === "AbortError" ? "The hazard request timed out." : error.message;
    }
    if (requestVersion !== tripVersion) {
      showMessage("Trip details changed. Find routes again to update the map.");
      return;
    }
    showMessage("Routes found. Checking weather and local records...");
    const routeData = await loadRouteData(routes);
    if (requestVersion !== tripVersion) {
      showMessage("Trip details changed. Find routes again to update the map.");
      return;
    }
    currentRoutes = routes;
    renderRoutes(routes, counts, routeData);
    if (origin.approximate || destination.approximate) {
      $("results-note").textContent += " A U.S. Census address location is approximate; check the map.";
    }
    routeFromLocation = useLocation && watchId !== null;
    lastRoutePosition = start;
    lastRouteTime = Date.now();
    showMessage(hazardError
      ? `Routes loaded, but hazard data is unavailable: ${hazardError}`
      : `Routes updated at ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. Select a route to highlight it.`, Boolean(hazardError));
  } catch (error) {
    const detail = error.name === "AbortError" ? "The request timed out." : error.message;
    showMessage(`Could not ${isRefresh ? "refresh" : "find"} routes: ${detail}${currentRoutes.length ? " The displayed routes are from the previous search." : ""}`, true);
  } finally {
    busy = false;
    $("find-button").disabled = false;
    $("refresh-button").disabled = false;
  }
}

$("route-form").addEventListener("submit", (event) => {
  event.preventDefault();
  closeSuggestions();
  findRoutes();
});

$("refresh-button").addEventListener("click", () => findRoutes(true));

[$("origin"), $("destination")].forEach((input) => input.addEventListener("input", () => {
  tripVersion++;
  routeFromLocation = false;
  $("refresh-button").hidden = true;
  if (currentRoutes.length) showMessage("Trip details changed. The displayed routes are from the previous search.");
}));
