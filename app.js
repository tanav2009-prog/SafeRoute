import { createBookmarks } from "./bookmarks.mjs";
import { placeRequest, placeSuggestions } from "./places.mjs";
import { driveSamples, matchRoads, roadProfile, roadTags, forecastProfile } from "./drive.mjs";
import { loadSoutheast, southeastLines } from "./southeast.mjs";
import { boundaryURL, loadCrashes, insideArea, localRecords, rank, names, safetyScores, scoreReason, differences } from "./evidence.mjs";
import { fastestIndex, compareRoute, scoreChoice } from "./comparison.mjs";
import { routeCorridor } from "./corridor.mjs";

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

const bookmarks = createBookmarks();
let bookmarkPin;
let previewField;
function clearBookmarkPin() {
  bookmarkPin?.setMap(null);
  bookmarkPin = null;
  previewField = null;
}

function previewBookmark(field, item) {
  clearBookmarkPin();
  previewField = field;
  $(field+"-accuracy").textContent = "★ "+item.name+" · "+item.label+
    (item.point.approximate ? " · Approximate location" : "");
  if (!map) return;
  const position = {lat:item.point.lat,lng:item.point.lng};
  bookmarkPin = new google.maps.Marker({map,position,title:item.name});
  map.setCenter(position);
  map.setZoom(16);
}

function useBookmark(field, item) {
  if (field==="origin" && watchId!==null) stopTracking();
  const input = $(field);
  input.value = item.name;
  input.dispatchEvent(new Event("input",{bubbles:true}));
  input.focus();
}

function saveCandidate(field) {
  if (field==="origin" && watchId!==null) {
    if (!locationReady || !position) return null;
    return {point:{...position},label:"GPS near "+$("origin").value};
  }
  const label = $(field).value.trim();
  const existing = bookmarks.find(label);
  if (existing) return existing;
  const point = geocodeCache.get(label.toLowerCase());
  return point && {label,point};
}

function renderBookmarks() {
  const list = $("saved-list");
  list.replaceChildren();
  const items = bookmarks.matches("");
  $("bookmarks").textContent = items.length ? "★ Saved places ("+items.length+")" : "☆ Saved places";
  for (const item of items) {
    const row = document.createElement("article");
    const title = document.createElement("strong");
    title.textContent = item.name;
    const address = document.createElement("small");
    address.textContent = item.label;
    row.append(title,address);
    for (const [field,label] of [["origin","Start here"],["destination","Go here"]]) {
      const button = document.createElement("button");
      button.className = "text-action";
      button.textContent = label;
      button.onclick = () => {
        $("places-dialog").close();
        useBookmark(field,item);
      };
      row.append(button);
    }
    const remove = document.createElement("button");
    remove.className = "text-action";
    remove.textContent = "Remove";
    remove.onclick = () => {
      if (!confirm("Remove “"+item.name+"” from saved places?")) return;
      try {
        const fields = ["origin","destination"].filter(field =>
          !$(field).disabled && bookmarks.find($(field).value)===item);
        if (previousOrigin && bookmarks.find(previousOrigin.value)===item) previousOrigin=null;
        bookmarks.remove(item.name);
        for (const field of fields) {
          $(field).value="";
          $(field).dispatchEvent(new Event("input",{bubbles:true}));
        }
        renderBookmarks();
        $("bookmark-status").textContent="Removed "+item.name+".";
      } catch (error) { $("bookmark-status").textContent=error.message; }
    };
    row.append(remove);
    list.append(row);
  }
  const source = $("bookmark-source");
  const candidates = ["destination","origin"].map(field=>[field,saveCandidate(field)]).filter(([,item])=>item);
  source.replaceChildren();
  for (const [field] of candidates) {
    source.add(new Option(field==="destination" ? "Destination" : watchId!==null ? "Current GPS position" : "Starting point",field));
  }
  source.disabled = !candidates.length;
  $("bookmark-name").disabled = !candidates.length;
  $("bookmark-form").querySelector("button").disabled = !candidates.length;
  source.onchange = () => {
    const selected = candidates.find(([field])=>field===source.value)?.[1];
    $("bookmark-address").textContent = selected?.label || "Choose a place from the trip suggestions or use your location, then reopen Saved places.";
  };
  source.onchange();
  $("bookmark-form").onsubmit = event=>{
    event.preventDefault();
    const selected = candidates.find(([field])=>field===source.value)?.[1];
    if (!selected) return;
    const name = $("bookmark-name").value.trim();
    try {
      bookmarks.save(name,selected.label,selected.point);
      $("bookmark-name").value="";
      renderBookmarks();
      $("bookmark-status").textContent = "Saved “"+name+"”. Type it in either trip field.";
    } catch (error) { $("bookmark-status").textContent=error.message; }
  };
}
$("bookmarks").onclick = () => {
  closeSuggestions();
  $("bookmark-status").textContent="";
  renderBookmarks();
  $("places-dialog").showModal();
};
$("close-places").onclick = ()=>$("places-dialog").close();
renderBookmarks();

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

async function mapKey(action, key) {
  if (!["localhost", "127.0.0.1"].includes(location.hostname)) throw Error("Local server only");
  const result = await fetchJSON("/api/map-key", {
    method: "POST", headers: {"Content-Type": "application/json"},
    body: JSON.stringify({action, key}),
  }, 3000);
  return result.key;
}

let serverKey = "";
let keyWrite = Promise.resolve();
window.initializeMap = function () {
  map = new google.maps.Map($("map"), {
    center: { lat: 39.5, lng: -98.35 },
    zoom: 4,
    mapTypeControl: false,
    streetViewControl: false,
    fullscreenControl: true,
  });
  map.addListener?.("idle",updateNearby);
  const traffic = new google.maps.TrafficLayer();
  traffic.setMap(map);
  const toggle = $("traffic");
  toggle.disabled = false;
  toggle.lastChild.textContent = "Traffic on";
  toggle.onclick = () => {
    const on = toggle.getAttribute("aria-pressed") !== "true";
    traffic.setMap(on ? map : null);
    toggle.setAttribute("aria-pressed", String(on));
    toggle.lastChild.textContent = on ? "Traffic on" : "Traffic off";
  };
  $("map-placeholder").hidden = true;
  $("map-placeholder").style.display = "none";
  const key = pendingKey;
  pendingKey = "";
  $("api-key").value = "";
  $("remove-key").hidden = false;
  if (position) updatePositionMarker();
  if (previewField) previewBookmark(previewField,bookmarks.find($(previewField).value));
  showMessage("Map ready. Enter your trip details to find routes.");
  if (!key || mapsAuthFailed) return;
  keyWrite = (async () => {
    try {
      if (key !== serverKey) await mapKey("save", key);
      serverKey = key;
      try { localStorage.removeItem(KEY_STORAGE); } catch {}
    } catch {
      try {
        localStorage.setItem(KEY_STORAGE, key);
        showMessage("Key saved only in this browser. Restart server.py to enable shared storage.");
      } catch {
        showMessage("Map ready, but your key could not be saved.", true);
      }
    }
    try { sessionStorage.removeItem(KEY_STORAGE); } catch {}
  })();
};

window.gm_authFailure = function () {
  mapsAuthFailed = true;
  map = null;
  try { sessionStorage.removeItem(KEY_STORAGE); } catch {}
  pendingKey = "";
  $("remove-key").hidden = false;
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
async function restoreKey() {
  const button = $("key-form").querySelector("button");
  button.disabled = true;
  try { serverKey = await mapKey("read"); } catch {}
  let key = serverKey;
  try { key = sessionStorage.getItem(KEY_STORAGE) || key || localStorage.getItem(KEY_STORAGE); } catch {}
  button.disabled = false;
  if (key) {
    $("remove-key").hidden = false;
    loadMap(key);
  }
}
restoreKey();

$("remove-key").addEventListener("click", async () => {
  await keyWrite;
  try { localStorage.removeItem(KEY_STORAGE); } catch {}
  try { sessionStorage.removeItem(KEY_STORAGE); } catch {}
  try { await mapKey("remove"); } catch {
    showMessage("Browser copy cleared. Could not confirm removal from the local server.", true);
    return;
  }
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
  $("origin").placeholder = "Business, landmark or address";
  if (previousOrigin) {
    $("origin").value = previousOrigin.value;
    $("origin-accuracy").textContent = previousOrigin.accuracy;
    previousOrigin = null;
  }
  updateNearby();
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
    updateNearby();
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
  if (previewField==="origin") clearBookmarkPin();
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
  updateNearby();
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
  if (selected.bookmark) {
    useBookmark(field,selected.bookmark);
    return;
  }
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
  if (/^7\s+eleven\b/i.test(address)) return null;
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

function searchCenter(field) {
  if (field==="destination" && locationReady && position) return {...position,source:"your location"};
  const other = field==="destination" ? "origin" : "destination";
  const point = bookmarks.find($(other).value)?.point || geocodeCache.get($(other).value.trim().toLowerCase());
  if (point) return {...point,source:field==="destination" ? "your start" : "your destination"};
  if (map?.getZoom?.()>=10) {
    const center = map.getCenter()?.toJSON();
    if (center) return {...center,source:"map center"};
  }
  return null;
}

function updateNearby() {
  const anchor = searchCenter("destination");
  $("nearby").hidden = !anchor;
  $("search-area").textContent = anchor ? "Find places near "+anchor.source : "";
}

$("nearby").addEventListener("click",event=>{
  const term = event.target.dataset.search;
  if (!term) return;
  const target = $("destination");
  target.focus();
  target.value = term;
  target.dispatchEvent(new Event("input",{bubbles:true}));
});

const placeCache = new Map();
async function searchPlaces(query, field, signal, anchor=searchCenter(field)) {
  const request = placeRequest(query,anchor,US_COUNTRIES);
  const url = (request.category ? PHOTON_REVERSE : PHOTON)+"?"+request.params;
  let features = placeCache.get(url);
  if (!features) {
    const response = await fetch(url,{signal});
    if (!response.ok) throw Error("Place search unavailable");
    features = (await response.json()).features;
    if (!Array.isArray(features)) throw Error("Invalid place response");
    if (placeCache.size>=30) placeCache.delete(placeCache.keys().next().value);
    placeCache.set(url,features);
  }
  return placeSuggestions(features,request,anchor,US_COUNTRIES,distanceMeters);
}

function displaySuggestions(field, items) {
  suggestions = items;
  const list = $(field+"-suggestions");
  list.replaceChildren();
  items.forEach((item,index)=>{
    const option = document.createElement("li");
    option.id = field+"-option-"+index;
    option.setAttribute("role","option");
    option.setAttribute("aria-selected","false");
    if (item.name) {
      const name = document.createElement("strong");
      name.textContent = item.name;
      option.append(name);
      if (item.distance!=null) {
        const distance = document.createElement("span");
        distance.textContent = item.distance<0.1 ? "<0.1 mi" : item.distance.toFixed(1)+" mi";
        option.append(distance);
      }
      const address = document.createElement("small");
      address.textContent = item.address;
      option.append(address);
    } else {
      option.textContent = item.label+(item.needsHouseCheck ? " (street match · check house number)" :
        item.point.approximate ? " (approximate · U.S. Census)" : "");
    }
    option.addEventListener("pointerdown",event=>event.preventDefault());
    option.addEventListener("click",()=>selectSuggestion(index));
    list.append(option);
  });
  list.hidden = !items.length;
  $(field).setAttribute("aria-expanded",String(Boolean(items.length)));
}

async function loadSuggestions(field, query, version) {
  if (version !== suggestionVersion) return;
  const controller = new AbortController();
  suggestionController = controller;
  lastSuggestionTime = Date.now();
  const timeout = setTimeout(() => controller.abort(), 10000);
  const status = $(field+"-suggestion-status");
  status.textContent = "Searching places and addresses…";
  try {
    if (!houseAddressParts(query)) {
      const anchor = searchCenter(field);
      const items = await searchPlaces(query,field,controller.signal,anchor);
      if (version !== suggestionVersion) return;
      displaySuggestions(field,items);
      status.textContent = items.length
        ? items.length+" matches"+(anchor ? " · straight-line miles from "+anchor.source : " · Add a city for local results")
        : "No U.S. matches. Try the business name with its city or ZIP.";
      return;
    }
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
    displaySuggestions(field,suggestions);
    const unavailable = photon.status === "rejected" || census.status === "rejected";
    $(`${field}-suggestion-status`).textContent = suggestions.length
      ? `${suggestions.length} suggestions available. Use the arrow keys to select.${suggestions[0].needsHouseCheck ? " Select a street to check the house number." : ""}${unavailable ? " Some address services are unavailable." : ""}`
      : unavailable ? "Some address services are unavailable. You can still enter the full address."
        : requestedAddress && !isCompleteUSAddress(query)
          ? "Add a city and state abbreviation or ZIP code to find this house number."
          : "No U.S. suggestions found. Check the house number and address.";
  } catch (error) {
    if (version === suggestionVersion) {
      $(`${field}-suggestion-status`).textContent = "Place search unavailable. Try a full address or retry shortly.";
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
    if (previewField===field) clearBookmarkPin();
    if (!query || input.disabled) return;
    const saved = bookmarks.find(query);
    if (saved) {
      previewBookmark(field,saved);
      return;
    }
    suggestionField = field;
    const matches = bookmarks.matches(query);
    if (matches.length) {
      displaySuggestions(field,matches.slice(0,8).map(item=>({
        name:"★ "+item.name, address:item.label, bookmark:item,
      })));
      $(field+"-suggestion-status").textContent = "Saved places · Keep typing to narrow your search.";
      return;
    }
    if (/^\d+[a-z]?$/i.test(query) && !/^\d{5}$/.test(query)) {
      $(`${field}-suggestion-status`).textContent = "Add a street, city and state abbreviation or ZIP code to find a house number.";
      return;
    }
    if (query.length < 2) return;
    const version = suggestionVersion;
    const wait = Math.max(300, lastSuggestionTime + 800 - Date.now());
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
    } else if (event.key === "Enter" && suggestionField === field && suggestions.length) {
      event.preventDefault();
      selectSuggestion(Math.max(0,activeSuggestion));
    }
  });
  input.addEventListener("blur", () => {
    if (suggestionField === field) closeSuggestions();
  });
});

async function confirmPlace(field, query, version, anchor=searchCenter(field)) {
  if (bookmarks.find(query) || houseAddressParts(query) || geocodeCache.has(query.toLowerCase())) return false;
  const items = await searchPlaces(query,field,AbortSignal.timeout(8000),anchor).catch(()=>[]);
  if (version!==tripVersion) return true;
  const category = placeRequest(query,anchor,US_COUNTRIES).category;
  if (category && !items.length) throw Error("No nearby matches. Try a business name or add a city.");
  if (!category && !items[0]?.business) return false;
  closeSuggestions();
  $(field).focus();
  suggestionField = field;
  displaySuggestions(field,items);
  $(field+"-suggestion-status").textContent = "Choose a location to confirm the branch.";
  showMessage("Select the business location, then find routes.");
  return true;
}

async function geocode(address) {
  const saved = bookmarks.find(address);
  if (saved) return saved.point;
  const key = address.trim().toLowerCase();
  if (geocodeCache.has(key)) return geocodeCache.get(key);
  const wait = Math.max(0, nextGeocodeTime - Date.now());
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  nextGeocodeTime = Date.now() + 1100;
  const params = new URLSearchParams({ q: address, countrycodes:[...US_COUNTRIES].join(","), format: "jsonv2", limit: "1", addressdetails: "1" });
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
  if (!results.length || !exactHouse) throw new Error("Place or address not found. Try adding the city or ZIP and select a suggestion.");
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

let roadCache;
async function getHazardCounts(routes) {
  const samples = routes.map((route) => sampleRoute(route.geometry.coordinates));
  const queries = samples.flat().map((point) =>
    `nwr(around:${SAMPLE_RADIUS},${point.lat.toFixed(5)},${point.lng.toFixed(5)})["hazard"];`,
  );
  const samplesByTime = routes.map(route=>driveSamples(route,SAMPLE_COUNT));
  const ids = [...new Set(samplesByTime.flat().flatMap(s=>s.nodes || []))];
  const roads = ids.length ? `node(id:${ids.join(",")});way(bn)["highway"];out body;` : "";
  const query = `[out:json][timeout:20];(${queries.join("")});out center;${roads}`;
  if (roadCache?.query === query && Date.now()-roadCache.time < 300000) return roadCache;
  const data = await fetchJSON(`${OVERPASS}?${new URLSearchParams({ data: query })}`, {}, 30000);
  if (!Array.isArray(data.elements) || data.remark) {
    throw new Error(data.remark || "Invalid hazard data");
  }
  const ways = data.elements.filter(e=>e.type==="way" && e.nodes);
  const hazards = [...new Map(data.elements.filter(e=>e.tags?.hazard != null && (e.center || e.type==="node"))
    .map(e=>[e.type+e.id,e])).values()];
  const tags = samplesByTime.map(s=>matchRoads(s,ways));
  const counts = samples.map((routeSamples) => hazards.filter((element) => {
    const point = element.type === "node" ? element : element.center;
    return point && Number.isFinite(point.lat) && Number.isFinite(point.lon) &&
      routeSamples.some((sample) => distanceMeters(sample, { lat: point.lat, lng: point.lon }) <= SAMPLE_RADIUS);
  }).length);
  roadCache = {counts,tags,query,time:Date.now()};
  return roadCache;
}

function chooseLabels(routes, counts, fastest) {
  const labels = routes.map(() => []);
  labels[fastest].push("Fastest");
  if (counts && Math.max(...counts) > Math.min(...counts)) {
    const fewest = counts.reduce((best, count, index) =>
      count < counts[best] || (count === counts[best] && routes[index].duration < routes[best].duration) ? index : best, 0);
    labels[fewest].push("Fewer mapped hazards");
  }
  return labels;
}

async function loadRouteData(routes) {
  const local = routes.some(r => routeCorridor(r.geometry.coordinates, SAMPLE_RADIUS, [-122.46,47.48,-122.22,47.75]));
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 19);
  const query = new URLSearchParams({
    "$select": "offense_date,offense_category,latitude,longitude",
    "$where": `offense_date >= '${since}'`,
    "$order": "offense_date DESC",
    "$limit": "10001",
  });
  const samples = routes.map((route) => sampleRoute(route.geometry.coordinates));
  const points = samples.flat();
  const departure = Date.now();
  const weatherQuery = new URLSearchParams({
    hourly: "weather_code,temperature_2m,visibility,wind_gusts_10m,is_day,precipitation_probability",
    forecast_hours: Math.min(168,Math.ceil(Math.max(...routes.map(r=>r.duration))/3600)+3),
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
      routes.some(r=>routeCorridor(r.geometry.coordinates,SAMPLE_RADIUS,[-125,45.5,-116.8,49.1]))
        ? fetchJSON("/api/work-zones", {}, 20000) : null,
      local ? fetchJSON(`${SEATTLE_CRIME}?${query}`, {}, 20000) : null,
      local ? loadCrashes(fetchJSON) : null,
      local ? fetchJSON(boundaryURL) : null,
      loadSoutheast(routes, fetchJSON),
      fetchJSON(`${WEATHER}?${weatherQuery}`, {}, 20000),
    ]),
    Promise.allSettled([...alertRequests.values()]),
  ]);
  const [workZones, crime, crashes, boundary, southeast, weather] = sources;
  const alertResults = new Map([...alertRequests.keys()].map((key, index) => [key, alerts[index]]));
  return { departure, workZones, crime, crashes, boundary, southeast:southeast.value, weather, alertPoints, alertResults };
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

function weatherLines(data, index, metrics, route) {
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
  metrics.alertNames = [...new Set([...alerts.values()].map(alert => alert.event))];
  if (available.length === 3) {
    metrics.alerts = alerts.size;
    const multipliers = {Extreme:3, Severe:2, Moderate:1, Minor:0.5};
    metrics.alertLoad = [...alerts.values()].reduce((n,a)=>n+(multipliers[a.severity] ?? 1),0);
  }
  lines.push(...forecastProfile(weather,driveSamples(route,SAMPLE_COUNT),data.departure,metrics));
  if (valid.length === SAMPLE_COUNT) {
    metrics.weather = valid.filter(e => e.current.weather_code >= 45).length;
    lines.push(`Fog or precipitation: ${metrics.weather}/${SAMPLE_COUNT} samples.`);
  }
  const descriptions = [...alerts.values()].slice(0, 4).map((alert) =>
    `${alert.event}${alert.expires && Number.isFinite(Date.parse(alert.expires)) ? ` (expires ${new Date(alert.expires).toLocaleString()})` : ""}`);
  lines.push(available.length
    ? `NWS alerts at start, midpoint and end: ${alerts.size}${descriptions.length ? ` — ${descriptions.join("; ")}` : ""}${available.length < 3 ? ` (${3 - available.length} point checks unavailable)` : ""}.`
    : "NWS weather alerts: unavailable at all checked points.");
  return lines;
}

function routeDataLines(route, data, index, metrics) {
  const path = route.geometry.coordinates;
  const nearWashington = routeCorridor(path, SAMPLE_RADIUS, [-125, 45.5, -116.8, 49.1]);
  const nearSeattle = routeCorridor(path, SAMPLE_RADIUS, [-122.46, 47.48, -122.22, 47.75]);
  const lines = [];
  if (!nearWashington) {
    lines.push("WA work zones: unavailable along this route (Washington only).");
  } else if (data.workZones.status === "fulfilled" && Array.isArray(data.workZones.value.features)) {
    const feed = data.workZones.value;
    const updated = Date.parse(feed.feed_info?.update_date);
    if (Number.isFinite(updated) && Date.now() - updated < 48 * 60 * 60 * 1000 && updated <= Date.now() + 300000) {
      const active = feed.features.filter((feature) =>
        feature.properties?.event_status === "active" && nearWashington.nearGeometry(feature.geometry ?? {}));
      if (path.every(([x,y])=>x>=-125 && x<=-116.8 && y>=45.5 && y<=49.1)) metrics.workZones = active.length;
      metrics.nearbyWork = active.length;
      const descriptions = active.slice(0, 3).map((feature) =>
        feature.properties?.core_details?.description || "No description provided");
      lines.push(`WA state work zones near route: ${active.length}${descriptions.length ? ` — ${descriptions.join("; ")}` : ""}. Feed updated ${new Date(updated).toLocaleString()}.`);
    } else {
      lines.push("WA work zones: unavailable (feed timestamp missing or stale).");
    }
  } else {
    lines.push("WA work zones: unavailable.");
  }
  if (nearSeattle) {
    const covered = insideArea(path, data.boundary.value);
    for (const key of ["crashes", "offenses"]) {
      const rows = key === "crashes" ? data.crashes.value : data.crime.value;
      const result = localRecords(rows, key, nearSeattle, covered);
      metrics[key] = result.value;
      if (key==="crashes") metrics.severe = result.severe;
      lines.unshift(result.text);
    }
  } else {
    lines.unshift(...southeastLines(path, data.southeast, metrics, SAMPLE_RADIUS));
  }
  if (route.legs?.length && route.legs.every(leg => Array.isArray(leg.steps) && leg.steps.length)) {
    const steps = route.legs.flatMap(leg => leg.steps);
    metrics.turns = steps.filter(step => ["turn","merge","fork","on ramp","off ramp","roundabout","rotary"].includes(step.maneuver?.type)).length;
    lines.push(`Turns, ramps, forks and merges: ${metrics.turns} · ${steps.filter(step => step.maneuver?.type === "turn" && step.maneuver.modifier?.includes("left")).length} left turns.`);
  }
  lines.push(...roadProfile(route,metrics));
  lines.push(...weatherLines(data, index, metrics, route));
  lines.push(...roadTags(data.tags?.[index],metrics,metrics.daylight));
  return lines;
}

function drawRoutes(routes) {
  clearBookmarkPin();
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
  $("fit").hidden = false;
  $("fit").onclick = () => map.fitBounds(bounds,60);
  map.fitBounds(bounds, 60);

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
  $("matrix").querySelectorAll("[data-route]").forEach(cell => {
    const active = Number(cell.dataset.route) === index;
    cell.classList.toggle("active", active);
    if (cell.firstElementChild) cell.firstElementChild.setAttribute("aria-pressed", String(active));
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

$("swap").onclick = () => {
  if ($("origin").disabled || watchId !== null) {
    showMessage("Stop location tracking before swapping stops.", true);
    return;
  }
  const a = $("origin"), b = $("destination");
  const accuracy = [$("origin-accuracy").textContent, $("destination-accuracy").textContent];
  [a.value, b.value] = [b.value, a.value];
  for (const field of [a,b]) field.dispatchEvent(new Event("input", {bubbles:true}));
  closeSuggestions();
  [$("destination-accuracy").textContent, $("origin-accuracy").textContent] = accuracy;
};

$("priority").addEventListener("change", () => {
  $("budget").hidden = $("priority").value !== "score";
});

function buildMatrix(metrics, scores) {
  $("compare").hidden = metrics.length < 2;
  const table = document.createElement("table");
  const header = table.createTHead().insertRow();
  header.append(document.createElement("th"));
  metrics.forEach((_,i) => {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.dataset.route = i;
    const button = document.createElement("button");
    button.textContent = "Route "+(i+1);
    button.onclick = () => selectRoute(i);
    cell.append(button);
    header.append(cell);
  });
  const body = table.createTBody();
  const fields = [
    ["Score / 10", (_,i) => scores[i]?.toFixed(1)],
    ["Minutes", r => Math.max(1,Math.round(r.duration/60))],
    ["Miles", r => (r.distance/1609.344).toFixed(1)],
    [metrics.some(r => r.fatalOnly) ? "Fatal crashes" : "Crashes", r => r.crashes],
    ["Offenses", r => r.offenses], ["Alerts", r => r.alerts],
    ["Work zones", r => r.workZones],
    ["Wet or foggy¹", r => r.weather], ["Hazards", r => r.hazards],
    ["Turns & merges", r => r.turns],
    ["Left turns", r => r.left], ["Junctions",r=>r.junctions],
    ["Bends",r=>r.bends], ["55+ mph est.",r=>r.fastShare==null?null:Math.round(r.fastShare*100)+"%"],
    ["After dark",r=>r.night==null?null:Math.round(r.night*100)+"%"],
    ["Gusts (mph)",r=>r.gust==null?null:Math.round(r.gust)],
    ["Visibility (mi)",r=>r.visibility?.toFixed(1)],
    ["Crashes / mi",r=>r.crashes==null || !r.distance ? null : (r.crashes*1609.344/r.distance).toFixed(2)],
    ["Offenses / mi",r=>r.offenses==null || !r.distance ? null : (r.offenses*1609.344/r.distance).toFixed(2)],
  ];
  for (const [label, read] of fields) {
    const row = body.insertRow();
    const heading = document.createElement("th");
    heading.scope = "row";
    heading.textContent = label;
    row.append(heading);
    metrics.forEach((item,i) => {
      const cell = row.insertCell();
      cell.dataset.route = i;
      cell.textContent = read(item,i) ?? "—";
    });
  }
  $("matrix").replaceChildren(table,"— Unavailable · ¹ Samples with fog or precipitation out of 12.");
}

function scoreDetails(safety, index) {
  const panel = document.createElement("details");
  panel.className = "disclosure score-details";
  const summary = document.createElement("summary");
  summary.textContent = "How Route "+(index+1)+" was scored";
  panel.append(summary);
  const raw = safety.raw[index];
  if (safety.scores.length>1 && raw!==null) {
    const compare = document.createElement("label");
    compare.textContent = "Point differences vs ";
    const select = document.createElement("select");
    safety.scores.forEach((score,i)=>{
      if (i!==index) select.add(new Option("Route "+(i+1),String(i)));
    });
    const explanation = document.createElement("p");
    select.onchange = () => {
      const changes = differences(safety,index,Number(select.value));
      explanation.textContent = changes.length ? changes.map(({label,delta})=>
        label+" "+(delta>0?"+":"−")+(Math.abs(delta)<0.005?"<0.01":Math.abs(delta).toFixed(2))
      ).join(" · ")+". Positive values favor this route." : "No differences in the scored factors.";
    };
    select.onchange();
    compare.append(select);
    panel.append(compare,explanation);
  }
  for (const part of safety.breakdowns[index]) {
    const line = document.createElement("div");
    const label = document.createElement("span");
    const points = document.createElement("strong");
    const count = Number.isFinite(part.count) ? Number(part.count.toFixed(3)) : "Unavailable";
    label.textContent = part.label+" · "+count;
    if (part.shared) {
      const formula = document.createElement("small");
      formula.textContent = `9 × ${part.weight}/${Number(safety.total.toFixed(2))} × ${count}/(${count} + ${part.scale})`;
      if (part.detail) {
        const detail = document.createElement("small");
        detail.textContent = part.detail;
        label.append(detail);
      }
      label.append(formula);
    }
    if (!part.shared) {
      label.textContent = part.label+" · "+count;
      const note = document.createElement("small");
      note.textContent = Number.isFinite(part.count) ? "Excluded because another route lacks data" : "Missing data";
      label.append(note);
    }
    points.textContent = raw === null ? "—" : part.deduction === 0 ? "0.00" :
      part.deduction < 0.005 ? "<0.01 off" : "−"+part.deduction.toFixed(2);
    line.append(label,points);
    panel.append(line);
  }
  const total = document.createElement("p");
  total.textContent = raw === null ? "No score calculated." :
    `10 − ${(10-raw).toFixed(3)} = ${raw.toFixed(3)} before display rounding. Each count is divided by the count plus its scale, then weighted. Missing factors use half their maximum deduction on every route.`;
  if (raw !== null && safety.uncertainty) {
    total.textContent += ` Varying only those missing factors from maximum to zero deductions gives ${(raw-safety.uncertainty).toFixed(1)}–${(raw+safety.uncertainty).toFixed(1)}. This is a sensitivity check, not a probability range.`;
  }
  if (safety.omitted.length) total.textContent += " Optional inputs without shared coverage: "+safety.omitted.join(", ")+".";
  panel.append(total);
  return panel;
}

function tripTimeline(route, timeline, tags, index) {
  const panel = document.createElement("details");
  panel.className = "disclosure timeline";
  const summary = document.createElement("summary");
  summary.textContent = "Route "+(index+1)+" · Forecast along the drive";
  panel.append(summary);
  const list = document.createElement("ol");
  timeline.forEach((point,i) => {
    const item = document.createElement("li");
    const title = document.createElement("strong");
    const miles = route.distance/1609.344*i/(timeline.length-1);
    const stage = i === 0 ? "Start" : i === timeline.length-1 ? "Arrival" : miles.toFixed(1)+" mi";
    const road = tags?.[i]?.name || tags?.[i]?.ref;
    title.textContent = [stage,"+"+Math.round(point.seconds/60)+" min",road,point.peak ? "Peak weather burden" : ""].filter(Boolean).join(" · ");
    const text = document.createElement("div");
    text.textContent = [
      point.day ? "Daylight" : "Dark", weatherDescription(point.code) || "Unknown",
      Math.round(point.temp)+" °F", point.probability+"% precipitation chance",
      "Gusts "+Math.round(point.gust)+" mph", (point.visibility/1609.344).toFixed(1)+" mi visibility",
    ].join(" · ");
    item.append(title,text);
    list.append(item);
  });
  panel.append(list);
  return panel;
}

function renderRoutes(routes, counts, routeData) {
  const fastest = fastestIndex(routes);
  const labels = chooseLabels(routes, counts, fastest);
  const list = $("route-list");
  list.replaceChildren();
  $("results-empty").hidden = true;
  const metrics = routes.map((r,i) => ({duration:r.duration, distance:r.distance, hazards:counts?.[i]}));
  const detailsByRoute = routes.map((r,i) => routeDataLines(r, routeData, i, metrics[i]));
  const safety = safetyScores(metrics);
  buildMatrix(metrics, safety.scores);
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
    const score = document.createElement("div");
    score.className = "safety-score";
    const value = document.createElement("strong");
    const rating = safety.scores[index];
    value.textContent = rating === null ? "Safety score unavailable" : `Safety score · ${rating.toFixed(1)}/10`;
    const coverage = document.createElement("span");
    coverage.textContent = `${safety.used.length} of ${safety.used.length+safety.missing.length} factors`;
    score.append(value, coverage);
    const explanation = document.createElement("div");
    explanation.className = "score-note";
    explanation.textContent = scoreReason(safety,index);
    const adjustment = safety.breakdowns[index].filter(p => !p.shared)
      .reduce((sum,p) => sum+p.deduction,0);
    if (rating !== null && adjustment) explanation.textContent += " Shared missing-data deduction: −"+adjustment.toFixed(2)+".";
    explanation.textContent += " Experimental, not a safety prediction.";
    button.append(top, score, explanation, bottom);
    const warnings = [...metrics[index].alertNames];
    if (metrics[index].nearbyWork) warnings.push("Nearby work zones: "+metrics[index].nearbyWork);
    if (metrics[index].frozen) warnings.push("Possible snow or freezing conditions");
    if (metrics[index].visibility < 1) warnings.push("Forecast visibility under one mile");
    if (warnings.length) {
      const warning = document.createElement("div");
      warning.className = "route-warning";
      warning.textContent = warnings.join(" · ");
      button.append(warning);
    }
    const group = document.createElement("div");
    group.className = "route-group";
    group.append(button, scoreDetails(safety,index));
    if (metrics[index].timeline) {
      group.append(tripTimeline(route,metrics[index].timeline,routeData.tags?.[index],index));
    }
    if (routeData) {
      const evidence = document.createElement("div");
      evidence.className = "route-data";
      const lines = detailsByRoute[index];
      if (index !== fastest) lines.unshift(compareRoute(routes, index, fastest, counts));
      lines.forEach((text) => {
        const line = document.createElement("div");
        line.textContent = text;
        evidence.append(line);
      });
      const disclosure = document.createElement("details");
      disclosure.className = "disclosure";
      const summary = document.createElement("summary");
      summary.textContent = "Route "+(index+1)+" conditions and history";
      disclosure.append(summary, evidence);
      group.append(disclosure);
    }
    button.addEventListener("click", () => selectRoute(index));
    list.append(group);
  });
  const note = $("results-note");
  $("method").hidden = false;
  note.textContent = "Hazards cover 12 samples. Estimates exclude live traffic. Crash and police records are approximate and may be redacted or delayed. Nearby counts are not adjusted for traffic volume or reporting differences.";
  if (routeData) {
    note.textContent += " Crashes, work zones and police records are checked within about 500 feet of the route in each coverage area. Nearby records may relate to other streets. Work zones cover Washington state roads; police reports cover Atlanta and Seattle only. Southeast crash data covers fatal crashes in 2023–2024. Reports can be delayed, incomplete, or imprecise. No records does not mean safe, and the routing service may not avoid closures.";
    note.textContent += " Hourly weather uses estimated passage times for departure now. Timing excludes traffic and stops. Current conditions are used when forecasts are incomplete. NWS alerts are checked only at three points and may miss flooding or other hazards between them. Conditions and alerts can change; refresh and consult official sources before traveling.";
  }
  $("refresh-button").hidden = false;
  drawRoutes(routes);
  const priority = $("priority");
  function applyPriority() {
    const mode = priority.value;
    const scoreMode = mode === "score";
    const minutes = Number($("budget").querySelector(":checked").value);
    const choice = scoreMode ? scoreChoice(routes,safety.scores,minutes) : rank(metrics,mode);
    const {winner,tied,keys=[],missing=[]} = choice;
    const chosen = tied.length ? tied[fastestIndex(tied.map(i => routes[i]))] : fastest;
    const summary = $("ranking");
    summary.hidden = false;
    const title = document.createElement("strong");
    title.textContent = routes.length === 1 ? "Only one route returned" :
      winner !== null ? `Route ${winner+1} · Best match` :
      !tied.length ? "Insufficient data · fastest shown" : "Tie · quickest matching route shown";
    const reason = document.createElement("div");
    reason.textContent = chosen === fastest ? "Fastest estimate" : compareRoute(routes,chosen,fastest,counts);
    if (scoreMode && tied.length) {
      reason.textContent += ` · ${safety.scores[chosen].toFixed(1)}/10 · ${choice.eligible.length} of ${routes.length} within limit`;
    }
    if (missing.length) reason.textContent += " · Unavailable: "+missing.map(k=>names[k]).join(", ");
    summary.replaceChildren(title, reason);
    const factors = keys.map(k => names[k]+" ×"+choice.weights[k]).join(", ");
    $("weights").textContent = (mode==="balanced" ? "Balanced uses 75% experimental score penalty and 25% estimated time relative to the longest option. Small differences can be rounding." : scoreMode ? "Highest displayed score within the extra time allowed. Ties favor speed." :
      factors ? "Each factor is divided by its highest route value. Lower totals win. Weights: "+factors+"." : "No shared factors.") +
      " Open each score for its exact weights. Missing core inputs use a midpoint across routes. Additional road and forecast factors require shared coverage.";
    list.querySelectorAll(".route-badge").forEach((badge,i) => {
      if (scoreMode && tied.length && !choice.eligible.includes(i)) {
        badge.textContent = "Over time limit";
        return;
      }
      badge.textContent = [...(winner === i ? ["Best match"] : []), ...labels[i]].join(" · ") || "Alternative";
    });
    selectRoute(chosen);
  }
  priority.onchange = applyPriority;
  $("budget").onchange = applyPriority;
  applyPriority();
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
    if (!start && await confirmPlace("origin",originText,requestVersion)) return;
    const origin = start || await geocode(originText);
    if (requestVersion !== tripVersion) return;
    updateNearby();
    if (await confirmPlace("destination",destinationText,requestVersion,origin)) return;
    const destination = await geocode(destinationText);
    const coordinates = `${origin.lng},${origin.lat};${destination.lng},${destination.lat}`;
    const data = await fetchJSON(`${OSRM}${coordinates}?alternatives=true&overview=full&geometries=geojson&steps=true&annotations=nodes,distance,duration`);
    if (data.code !== "Ok" || !Array.isArray(data.routes) || !data.routes.length) {
      throw new Error(data.message || "No driving routes were found.");
    }
    const routes = data.routes.filter((route) => Number.isFinite(route.duration) &&
      Number.isFinite(route.distance) && Array.isArray(route.geometry?.coordinates) &&
      route.geometry.coordinates.length >= 2 &&
      route.geometry.coordinates.every((point) => Array.isArray(point) && point.length >= 2 &&
        Number.isFinite(point[0]) && Number.isFinite(point[1])));
    if (!routes.length) throw new Error("The route service returned invalid route data.");
    showMessage("Checking hazards, weather and local history...");
    const evidence = loadRouteData(routes);
    let counts = null, tags = null;
    let hazardError = "";
    try {
      ({counts,tags} = await getHazardCounts(routes));
    } catch (error) {
      hazardError = error.name === "AbortError" ? "The hazard request timed out." : error.message;
    }
    if (requestVersion !== tripVersion) {
      showMessage("Trip details changed. Find routes again to update the map.");
      return;
    }
    showMessage("Routes found. Checking weather and local records...");
    const routeData = await evidence;
    routeData.tags = tags;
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
  updateNearby();
  if (currentRoutes.length) showMessage("Trip details changed. The displayed routes are from the previous search.");
}));
