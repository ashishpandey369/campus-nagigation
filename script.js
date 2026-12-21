/* script.js — UI, map, search, filters, live heading & directions. */
(function () {
  const $ = s => document.querySelector(s);
  const state = { cat: "All", q: "", sel: null };
  const markers = {}, group = L.layerGroup(), routeLayer = L.layerGroup(), osmLayer = L.layerGroup();
  const center = [
    LOCATIONS.reduce((s, l) => s + l.lat, 0) / LOCATIONS.length,
    LOCATIONS.reduce((s, l) => s + l.lng, 0) / LOCATIONS.length
  ];
  const ZOOM = 17;

  const map = L.map("map", { zoomControl: false }).setView(center, ZOOM);
  L.control.zoom({ position: "bottomright" }).addTo(map);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap contributors" }).addTo(map);
  group.addTo(map); routeLayer.addTo(map); osmLayer.addTo(map);

  const catColor = c => (CATEGORIES[c] || CATEGORIES["Other Facilities"]).color;
  const catIcon = c => (CATEGORIES[c] || CATEGORIES["Other Facilities"]).icon;
  const byId = id => LOCATIONS.find(l => l.id === id);
  const km = m => m >= 1000 ? (m / 1000).toFixed(2) + " km" : Math.round(m) + " m";
  const mins = s => Math.max(1, Math.round(s / 60)) + " min";
  const esc = s => String(s ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

  /* ---- markers ---- */
  const icon = (l, sel) => L.divIcon({
    className: "", iconSize: [26, 26], iconAnchor: [13, 26], popupAnchor: [0, -26],
    html: `<span class="pin ${sel ? "sel" : ""}" style="background:${catColor(l.category)}"></span>`
  });

  function createPopupEl(l) {
    const wrap = document.createElement("div");
    wrap.className = "popup";
    const h3 = document.createElement("h3");
    h3.textContent = l.name;
    const small = document.createElement("small");
    small.textContent = l.category;
    const coords = document.createElement("div");
    coords.textContent = `📍 ${l.lat}, ${l.lng}`;
    const desc = document.createElement("div");
    desc.textContent = l.description;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Get Directions";
    btn.addEventListener("click", () => setDestination(locObj(l, { viaInsideCampus: true })));
    wrap.append(h3, small, coords, desc, btn);
    return wrap;
  }

  LOCATIONS.forEach(l => {
    markers[l.id] = L.marker([l.lat, l.lng], { icon: icon(l) }).bindPopup(() => createPopupEl(l));
    markers[l.id].on("click", () => select(l.id, false));
  });

  /* ---- filtering / list ---- */
  function visible() {
    const q = state.q.trim().toLowerCase();
    return LOCATIONS.filter(l => (state.cat === "All" || l.category === state.cat) &&
      (!q || (l.name + l.category + l.description).toLowerCase().includes(q)));
  }

  function render() {
    const v = visible();
    group.clearLayers();
    if (state.q.trim()) {
      v.forEach(l => group.addLayer(markers[l.id]));
    } else if (state.sel && markers[state.sel]) {
      group.addLayer(markers[state.sel]);
    }
    const listEl = $("#list");
    if (!v.length) {
      listEl.innerHTML = `<div class="msg warn">No surveyed locations in "${esc(state.cat)}"${state.q ? ` matching "${esc(state.q)}"` : ""} yet. Add them in locations.js.</div>`;
      return;
    }
    listEl.innerHTML = v.map(l => `
      <div class="card ${l.id === state.sel ? "active" : ""}" data-id="${esc(l.id)}">
        <div class="thumb">${l.photo ? `<img src="${esc(l.photo)}" alt="${esc(l.name)}">` : catIcon(l.category)}</div>
        <div><h3>${esc(l.name)}</h3><span class="tag" style="background:${catColor(l.category)}">${esc(l.category)}</span>
        <p>${esc(l.description)}</p><button type="button" data-id="${esc(l.id)}">View on Map</button></div></div>`).join("");
  }

  $("#list").addEventListener("click", e => {
    const c = e.target.closest(".card");
    if (c) { select(c.dataset.id, true); setDrawerOpen(false); }
  });

  $("#filters").innerHTML = ["All", ...Object.keys(CATEGORIES)]
    .map(c => `<button type="button" data-c="${esc(c)}" class="${c === "All" ? "on" : ""}">${esc(c)}</button>`).join("");
  $("#filters").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    state.cat = b.dataset.c;
    document.querySelectorAll("#filters button").forEach(x => x.classList.toggle("on", x === b));
    render();
  });

  function select(id, fly) {
    if (state.sel && markers[state.sel]) markers[state.sel].setIcon(icon(byId(state.sel)));
    state.sel = id;
    const l = byId(id);
    if (!l) return;
    if (!group.hasLayer(markers[id])) group.addLayer(markers[id]);
    markers[id].setIcon(icon(l, true));
    if (fly) map.flyTo([l.lat, l.lng], 19, { duration: 0.8 });
    markers[id].openPopup();
    render();
  }

  /* ---- top search + autocomplete ---- */
  $("#search").addEventListener("input", e => {
    state.q = e.target.value;
    $("#clearSearch").hidden = !state.q;
    render();
    const m = state.q ? visible().slice(0, 5) : [];
    $("#sugg").hidden = !m.length;
    $("#sugg").innerHTML = m.map(l => `<li data-id="${esc(l.id)}">${esc(l.name)} <small>· ${esc(l.category)}</small></li>`).join("");
  });
  $("#sugg").addEventListener("click", e => {
    const li = e.target.closest("li");
    if (li) { $("#sugg").hidden = true; select(li.dataset.id, true); }
  });
  $("#clearSearch").addEventListener("click", () => {
    $("#search").value = "";
    state.q = "";
    if (state.sel && markers[state.sel]) {
      markers[state.sel].setIcon(icon(byId(state.sel)));
      markers[state.sel].closePopup();
    }
    state.sel = null;
    $("#clearSearch").hidden = true;
    $("#sugg").hidden = true;
    render();
  });

  /* ---- live user location (500ms) + real-time facing direction cone ---- */
  let meMarker = null;
  let meCircle = null;
  let userLoc = null;
  let lastFix = null;
  let lastMovePt = null;
  let continuousDeg = 0;
  let hasAbsoluteHeading = false;
  let hasRelativeHeading = false;
  let watchId = null;
  let pollTimer = null;
  let geoInFlight = false;
  let orientationListenersBound = false;
  let absSensorStarted = false;
  let firstFixCallbacks = [];
  let firstErrCallbacks = [];
  let activeBridge = null;

  const meHtml = deg => `
    <div class="me-loc">
      <svg class="me-cone" viewBox="0 0 96 96" width="96" height="96" aria-hidden="true" style="transform:rotate(${deg}deg)">
        <defs>
          <radialGradient id="meBeam" cx="48" cy="48" r="45" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#2563eb" stop-opacity="0.52"/>
            <stop offset="55%" stop-color="#3b82f6" stop-opacity="0.24"/>
            <stop offset="100%" stop-color="#60a5fa" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <path d="M 48 48 L 23.4 11.5 A 44 44 0 0 1 72.6 11.5 Z" fill="url(#meBeam)"/>
        <path d="M 56.39 35.56 A 15 15 0 1 1 39.61 35.56" fill="none" stroke="#2563eb" stroke-width="2.5" stroke-linecap="round" opacity="0.9"/>
      </svg>
      <span class="me-dot"></span>
    </div>`;

  function applyHeading(deg) {
    if (typeof deg !== "number" || !Number.isFinite(deg)) return;
    const norm = ((deg % 360) + 360) % 360;
    const prevNorm = ((continuousDeg % 360) + 360) % 360;
    let delta = norm - prevNorm;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    continuousDeg += delta;
    if (meMarker) {
      const cone = meMarker.getElement()?.querySelector(".me-cone");
      if (cone) {
        cone.style.setProperty("--heading", continuousDeg + "deg");
        cone.style.transform = `rotate(${continuousDeg}deg)`;
      }
    }
  }

  function bearingDeg(a, b) {
    const rad = d => d * Math.PI / 180;
    const dLng = rad(b.lng - a.lng);
    const lat1 = rad(a.lat), lat2 = rad(b.lat);
    const y = Math.sin(dLng) * Math.cos(lat2);
    const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }

  function updateMeMarker(lat, lng, accuracy, fly) {
    const accText = Number.isFinite(accuracy) ? `You are here (±${Math.round(accuracy)} m)` : "You are here";
    if (!meMarker) {
      meMarker = L.marker([lat, lng], {
        icon: L.divIcon({ className: "me-wrap", iconSize: [96, 96], iconAnchor: [48, 48], html: meHtml(continuousDeg) }),
        zIndexOffset: 900
      }).addTo(map).bindPopup(accText);
    } else {
      meMarker.setLatLng([lat, lng]);
      if (meMarker.getPopup()) meMarker.setPopupContent(accText);
    }
    if (Number.isFinite(accuracy) && accuracy > 12 && accuracy < 1000) {
      if (!meCircle) {
        meCircle = L.circle([lat, lng], {
          radius: accuracy, color: "#2563eb", weight: 1, opacity: 0.35, fillColor: "#3b82f6", fillOpacity: 0.1, interactive: false
        }).addTo(map);
      } else {
        meCircle.setLatLng([lat, lng]).setRadius(accuracy);
      }
    } else if (meCircle) {
      meCircle.remove();
      meCircle = null;
    }
    if (fly) map.flyTo([lat, lng], Math.max(map.getZoom(), 18), { duration: 0.7 });
  }

  function tiltCompensatedHeading(alpha, beta, gamma) {
    const deg2rad = Math.PI / 180;
    const a = alpha * deg2rad;
    const b = (beta || 0) * deg2rad;
    const g = (gamma || 0) * deg2rad;
    const cX = Math.cos(b), cY = Math.cos(g), cZ = Math.cos(a);
    const sX = Math.sin(b), sY = Math.sin(g), sZ = Math.sin(a);
    // Use back-of-device vector (-Z) when phone is held upright, top (+Y) when held flat
    const vxZ = -cZ * sY - sZ * sX * cY;
    const vyZ = -sZ * sY + cZ * sX * cY;
    let hRad;
    if (Math.hypot(vxZ, vyZ) > 0.25) {
      hRad = Math.atan2(vxZ, vyZ);
    } else {
      const vxY = -sZ * cX;
      const vyY = cZ * cX;
      hRad = Math.atan2(vxY, vyY);
    }
    const screenAngle = (screen.orientation && typeof screen.orientation.angle === "number")
      ? screen.orientation.angle
      : (typeof window.orientation === "number" ? window.orientation : 0);
    return ((hRad * 180 / Math.PI) + screenAngle + 360) % 360;
  }

  function onOrientation(e, fromAbsoluteEvent) {
    if (typeof e.webkitCompassHeading === "number" && Number.isFinite(e.webkitCompassHeading)) {
      hasAbsoluteHeading = true;
      applyHeading(e.webkitCompassHeading);
      return;
    }
    if (typeof e.alpha !== "number" || !Number.isFinite(e.alpha)) return;
    const isAbs = fromAbsoluteEvent || e.absolute === true;
    if (isAbs) {
      hasAbsoluteHeading = true;
    } else if (hasAbsoluteHeading) {
      return;
    } else {
      hasRelativeHeading = true;
    }
    applyHeading(tiltCompensatedHeading(e.alpha, e.beta, e.gamma));
  }

  function startAbsoluteSensor() {
    if (absSensorStarted || typeof AbsoluteOrientationSensor !== "function") return;
    absSensorStarted = true;
    try {
      const sensor = new AbsoluteOrientationSensor({ frequency: 30, referenceFrame: "device" });
      sensor.addEventListener("reading", () => {
        const [x, y, z, w] = sensor.quaternion || [];
        if (!Number.isFinite(w)) return;
        const vxY = 2 * (x * y - w * z);
        const vyY = 1 - 2 * (x * x + z * z);
        let vx = vxY, vy = vyY;
        if (Math.hypot(vxY, vyY) < 0.35) {
          vx = -2 * (x * z + w * y);
          vy = -2 * (y * z - w * x);
        }
        const screenAngle = (screen.orientation && typeof screen.orientation.angle === "number")
          ? screen.orientation.angle
          : (typeof window.orientation === "number" ? window.orientation : 0);
        hasAbsoluteHeading = true;
        applyHeading((Math.atan2(vx, vy) * 180 / Math.PI + screenAngle + 360) % 360);
      });
      sensor.addEventListener("error", () => { absSensorStarted = false; });
      sensor.start();
    } catch (_) {
      absSensorStarted = false;
    }
  }

  async function startOrientation(fromUserGesture) {
    startAbsoluteSensor();
    if (fromUserGesture) {
      try {
        if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
          const res = await DeviceOrientationEvent.requestPermission();
          if (res !== "granted") return;
        }
      } catch (_) { /* ignore */ }
    }
    if (orientationListenersBound) return;
    orientationListenersBound = true;
    window.addEventListener("deviceorientationabsolute", e => onOrientation(e, true), true);
    window.addEventListener("deviceorientation", e => onOrientation(e, false), true);
  }

  function handleGeoPosition(pos, fly) {
    const { latitude: lat, longitude: lng, accuracy, heading } = pos.coords;
    const now = Date.now();
    const acc = Number.isFinite(accuracy) ? accuracy : 9999;

    // Reject noisy coarse cell/IP jumps when a recent accurate GPS fix exists
    if (lastFix && lastFix.accuracy <= 60 && (now - lastFix.ts) < 15000 && acc > Math.max(120, lastFix.accuracy * 3)) {
      return;
    }
    lastFix = { lat, lng, accuracy: acc, ts: now };
    userLoc = { lat, lng, accuracy: acc };

    if (!hasAbsoluteHeading) {
      if (typeof heading === "number" && Number.isFinite(heading)) {
        applyHeading(heading);
      } else if (!hasRelativeHeading && lastMovePt && Routing.dist(lastMovePt, userLoc) >= 2) {
        applyHeading(bearingDeg(lastMovePt, userLoc));
      }
    }
    if (!lastMovePt || Routing.dist(lastMovePt, userLoc) >= 2) {
      lastMovePt = { lat, lng };
    }

    updateMeMarker(lat, lng, acc, fly && !firstFixCallbacks.length);

    if (fromLoc && fromLoc.isCurrent) {
      fromLoc.lat = lat;
      fromLoc.lng = lng;
    }
    if (toLoc && toLoc.isCurrent) {
      toLoc.lat = lat;
      toLoc.lng = lng;
    }
    updateActiveBridge();

    if (firstFixCallbacks.length) {
      const cbs = firstFixCallbacks.splice(0);
      firstErrCallbacks.length = 0;
      updateMeMarker(lat, lng, acc, fly);
      cbs.forEach(cb => cb(userLoc));
    }
  }

  function startLocationWatch(onFirstFound, onErr, { fromUserGesture = true } = {}) {
    if (!navigator.geolocation) {
      onErr && onErr(new Error("Geolocation is not supported by this browser."));
      return;
    }
    startOrientation(fromUserGesture);
    if (onFirstFound) firstFixCallbacks.push(onFirstFound);
    if (onErr) firstErrCallbacks.push(onErr);

    if (userLoc && onFirstFound) {
      const cbs = firstFixCallbacks.splice(0);
      firstErrCallbacks.length = 0;
      updateMeMarker(userLoc.lat, userLoc.lng, userLoc.accuracy, true);
      cbs.forEach(cb => cb(userLoc));
    }

    navigator.geolocation.getCurrentPosition(
      pos => handleGeoPosition(pos, true),
      err => {
        if (!userLoc && firstErrCallbacks.length) {
          const errs = firstErrCallbacks.splice(0);
          firstFixCallbacks.length = 0;
          errs.forEach(cb => cb(err));
        }
      },
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 0 }
    );

    if (watchId === null) {
      watchId = navigator.geolocation.watchPosition(
        pos => handleGeoPosition(pos, false),
        () => {},
        { enableHighAccuracy: true, maximumAge: 0, timeout: 5000 }
      );
    }

    if (pollTimer === null) {
      pollTimer = setInterval(() => {
        if (geoInFlight || document.hidden) return;
        geoInFlight = true;
        navigator.geolocation.getCurrentPosition(
          pos => { geoInFlight = false; handleGeoPosition(pos, false); },
          () => { geoInFlight = false; },
          { enableHighAccuracy: true, maximumAge: 0, timeout: 1500 }
        );
      }, 500);
    }
  }

  // Start compass listeners early; auto-start 500ms GPS if permission was already granted
  startOrientation(false);
  if (navigator.permissions && navigator.permissions.query) {
    navigator.permissions.query({ name: "geolocation" }).then(p => {
      if (p.state === "granted") startLocationWatch(null, null, { fromUserGesture: false });
    }).catch(() => {});
  }

  $("#reset").addEventListener("click", () => {
    map.setView(center, ZOOM);
    if (state.sel && markers[state.sel]) {
      markers[state.sel].setIcon(icon(byId(state.sel)));
      markers[state.sel].closePopup();
    }
    state.sel = null;
    render();
  });

  $("#locate").addEventListener("click", () => {
    startLocationWatch(
      () => { if (meMarker) meMarker.openPopup(); },
      () => alert("Could not get your location. Please allow location access in the browser.")
    );
  });

  /* ---- responsive screen detection & drawer control ---- */
  const sidebarEl = $("#sidebar");
  const backdropEl = $("#backdrop");
  const menuBtn = $("#menuBtn");
  const closeSidebarBtn = $("#closeSidebar");

  const isDrawerLayout = () => window.innerWidth <= 860;

  function detectLayout() {
    const w = window.innerWidth;
    const mode = w < 640 ? "mobile" : w < 1024 ? "tablet" : "desktop";
    document.documentElement.dataset.device = mode;
    document.documentElement.dataset.touch = window.matchMedia("(pointer: coarse)").matches ? "true" : "false";
    if (!isDrawerLayout()) {
      sidebarEl.classList.remove("open");
      backdropEl.hidden = true;
    } else {
      backdropEl.hidden = !sidebarEl.classList.contains("open");
    }
    requestAnimationFrame(() => map.invalidateSize({ animate: false }));
  }

  function setDrawerOpen(open) {
    if (!isDrawerLayout()) return;
    sidebarEl.classList.toggle("open", open);
    backdropEl.hidden = !open;
    menuBtn.setAttribute("aria-expanded", String(open));
    setTimeout(() => map.invalidateSize({ animate: false }), 260);
  }

  menuBtn.addEventListener("click", () => setDrawerOpen(!sidebarEl.classList.contains("open")));
  closeSidebarBtn.addEventListener("click", () => setDrawerOpen(false));
  backdropEl.addEventListener("click", () => setDrawerOpen(false));

  window.addEventListener("resize", detectLayout);
  window.addEventListener("orientationchange", () => setTimeout(detectLayout, 180));
  if (typeof ResizeObserver === "function") {
    new ResizeObserver(() => map.invalidateSize({ animate: false })).observe($("#mapwrap"));
  }
  detectLayout();

  $("#settingsBtn").addEventListener("click", () => {
    const k = prompt("Optional: OpenRouteService API key (stored only in this browser). Leave empty to use the free OSM router; type 'clear' to remove.", "");
    if (k === null) return;
    if (k.trim().toLowerCase() === "clear") localStorage.removeItem("ors_key");
    else if (k.trim()) localStorage.setItem("ors_key", k.trim());
  });

  /* ---- directions: searchable source & destination, blue aim, inside campus ---- */
  let fromLoc = null;
  let toLoc = null;
  let searchControllers = { from: null, to: null };
  let searchTimers = { from: null, to: null };

  const fromInput = $("#fromInput");
  const toInput = $("#toInput");
  const fromMenu = $("#fromMenu");
  const toMenu = $("#toMenu");
  const clearFromBtn = $("#clearFrom");
  const clearToBtn = $("#clearTo");
  const useMyLocBtn = $("#useMyLoc");
  const insideCampusBtn = $("#insideCampusBtn");
  const campusPanel = $("#campusPanel");

  function locObj(l, extra = {}) {
    return {
      id: l.id || null,
      name: l.name,
      category: l.category || "",
      lat: l.lat,
      lng: l.lng,
      isCampus: true,
      isCurrent: false,
      viaInsideCampus: false,
      viaSearch: false,
      ...extra
    };
  }

  function blueAimSvg() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "18");
    svg.setAttribute("height", "18");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = '<circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="2.5" fill="currentColor"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>';
    return svg;
  }

  function previewEndpointPins() {
    activeBridge = null;
    routeLayer.clearLayers();
    if (fromLoc && !fromLoc.isCurrent) endMarker(fromLoc, "A").addTo(routeLayer);
    if (toLoc && !toLoc.isCurrent) endMarker(toLoc, "B").addTo(routeLayer);
  }

  function setSource(item) {
    fromLoc = item;
    fromInput.value = item ? item.name : "";
    const isCur = Boolean(item && item.isCurrent);
    fromInput.classList.toggle("has-gps", isCur);
    useMyLocBtn.classList.toggle("active", isCur);
    clearFromBtn.hidden = !fromInput.value;
    closeMenus();
    previewEndpointPins();
  }

  function setDestination(item) {
    toLoc = item;
    toInput.value = item ? item.name : "";
    clearToBtn.hidden = !toInput.value;
    closeMenus();
    closeCampusPanel();
    previewEndpointPins();
    if (item && !fromLoc) {
      map.flyTo([item.lat, item.lng], Math.max(map.getZoom(), 18), { duration: 0.6 });
    }
    if (item && item.viaInsideCampus) {
      if (fromLoc) {
        runDirections();
      } else {
        setDrawerOpen(true);
        sidebarEl.scrollTo(0, 0);
      }
    }
  }

  function selectCurrentAsSource() {
    useMyLocBtn.classList.add("active");
    fromInput.classList.add("has-gps");
    fromInput.value = userLoc ? "My Current Location" : "Locating current position…";
    clearFromBtn.hidden = false;
    closeMenus();

    if (userLoc) {
      setSource({
        id: null,
        name: "My Current Location",
        lat: userLoc.lat,
        lng: userLoc.lng,
        isCampus: false,
        isCurrent: true,
        viaInsideCampus: false,
        viaSearch: false
      });
      if (toLoc) runDirections();
      return;
    }

    startLocationWatch(
      loc => {
        setSource({
          id: null,
          name: "My Current Location",
          lat: loc.lat,
          lng: loc.lng,
          isCampus: false,
          isCurrent: true,
          viaInsideCampus: false,
          viaSearch: false
        });
        if (toLoc) runDirections();
      },
      () => {
        setSource(null);
        $("#result").innerHTML = `<div class="msg err">Could not access your current location. Allow location permission in the browser or search a starting place.</div>`;
      }
    );
  }

  function closeMenus() {
    fromMenu.hidden = true;
    toMenu.hidden = true;
    fromInput.setAttribute("aria-expanded", "false");
    toInput.setAttribute("aria-expanded", "false");
  }

  function closeCampusPanel() {
    campusPanel.hidden = true;
    insideCampusBtn.setAttribute("aria-expanded", "false");
  }

  function matchCampus(query) {
    const q = query.trim().toLowerCase();
    if (!q) return LOCATIONS.slice();
    return LOCATIONS.filter(l => (l.name + " " + l.category + " " + l.description).toLowerCase().includes(q));
  }

  async function queryNominatim(query, signal) {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&viewbox=77.35,13.00,77.60,12.80&q=${encodeURIComponent(query)}`;
    const res = await fetch(url, { signal, headers: { Accept: "application/json" } });
    if (!res.ok) return [];
    const data = await res.json();
    return (Array.isArray(data) ? data : []).map(item => ({
      id: null,
      name: item.name || item.display_name.split(",")[0],
      subtitle: item.display_name,
      lat: parseFloat(item.lat),
      lng: parseFloat(item.lon),
      isCampus: false,
      isCurrent: false,
      viaInsideCampus: false,
      viaSearch: true
    })).filter(x => Number.isFinite(x.lat) && Number.isFinite(x.lng));
  }

  function renderComboMenu(kind, campusMatches, remoteMatches, loading) {
    const menu = kind === "from" ? fromMenu : toMenu;
    const input = kind === "from" ? fromInput : toInput;
    menu.replaceChildren();

    if (kind === "from") {
      const gpsBtn = document.createElement("button");
      gpsBtn.type = "button";
      gpsBtn.className = "combo-item gps-opt";
      const textWrap = document.createElement("div");
      const title = document.createElement("div");
      title.textContent = "My Current Location";
      const sub = document.createElement("small");
      sub.textContent = "Use GPS as starting point";
      textWrap.append(title, sub);
      gpsBtn.append(blueAimSvg(), textWrap);
      gpsBtn.addEventListener("click", selectCurrentAsSource);
      menu.appendChild(gpsBtn);
    }

    campusMatches.forEach(l => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "combo-item";
      const iconSpan = document.createElement("span");
      iconSpan.textContent = catIcon(l.category);
      const textWrap = document.createElement("div");
      const title = document.createElement("div");
      title.textContent = l.name;
      const sub = document.createElement("small");
      sub.textContent = l.category;
      textWrap.append(title, sub);
      const badge = document.createElement("span");
      badge.className = "combo-badge campus";
      badge.textContent = "Campus";
      btn.append(iconSpan, textWrap, badge);
      btn.addEventListener("click", () => {
        const picked = locObj(l, { viaSearch: kind === "to" ? false : false });
        if (kind === "from") setSource(picked);
        else setDestination(picked);
      });
      menu.appendChild(btn);
    });

    remoteMatches.forEach(r => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "combo-item";
      const iconSpan = document.createElement("span");
      iconSpan.textContent = "📍";
      const textWrap = document.createElement("div");
      const title = document.createElement("div");
      title.textContent = r.name;
      const sub = document.createElement("small");
      sub.textContent = r.subtitle;
      textWrap.append(title, sub);
      const badge = document.createElement("span");
      badge.className = "combo-badge";
      badge.textContent = "Search";
      btn.append(iconSpan, textWrap, badge);
      btn.addEventListener("click", () => {
        if (kind === "from") setSource(r);
        else setDestination(r);
      });
      menu.appendChild(btn);
    });

    if (loading) {
      const msg = document.createElement("div");
      msg.className = "combo-empty";
      msg.textContent = "Searching places…";
      menu.appendChild(msg);
    } else if (!campusMatches.length && !remoteMatches.length && kind === "to") {
      const msg = document.createElement("div");
      msg.className = "combo-empty";
      msg.textContent = input.value.trim() ? "No matching places found." : "Type any place or click Inside Campus.";
      menu.appendChild(msg);
    }

    menu.hidden = false;
    input.setAttribute("aria-expanded", "true");
  }

  function handleSearchInput(kind) {
    const input = kind === "from" ? fromInput : toInput;
    const clearBtn = kind === "from" ? clearFromBtn : clearToBtn;
    const q = input.value.trim();

    clearBtn.hidden = !input.value;
    if (kind === "from") {
      fromLoc = null;
      fromInput.classList.remove("has-gps");
      useMyLocBtn.classList.remove("active");
    } else {
      toLoc = null;
      closeCampusPanel();
    }

    const campusMatches = matchCampus(q);
    clearTimeout(searchTimers[kind]);
    if (searchControllers[kind]) searchControllers[kind].abort();

    if (q.length < 2) {
      renderComboMenu(kind, campusMatches, [], false);
      return;
    }

    renderComboMenu(kind, campusMatches, [], true);
    searchTimers[kind] = setTimeout(async () => {
      const ctrl = new AbortController();
      searchControllers[kind] = ctrl;
      try {
        const remote = await queryNominatim(q, ctrl.signal);
        if (searchControllers[kind] === ctrl) {
          renderComboMenu(kind, campusMatches, remote, false);
        }
      } catch (err) {
        if (err.name !== "AbortError") renderComboMenu(kind, campusMatches, [], false);
      }
    }, 280);
  }

  fromInput.addEventListener("focus", () => {
    closeCampusPanel();
    toMenu.hidden = true;
    toInput.setAttribute("aria-expanded", "false");
    renderComboMenu("from", matchCampus(fromInput.value), [], false);
  });
  toInput.addEventListener("focus", () => {
    closeCampusPanel();
    fromMenu.hidden = true;
    fromInput.setAttribute("aria-expanded", "false");
    renderComboMenu("to", matchCampus(toInput.value), [], false);
  });

  fromInput.addEventListener("input", () => handleSearchInput("from"));
  toInput.addEventListener("input", () => handleSearchInput("to"));

  [fromInput, toInput].forEach(inp => {
    inp.addEventListener("keydown", e => {
      if (e.isComposing) return;
      if (e.key === "Enter") { e.preventDefault(); closeMenus(); runDirections(); }
      if (e.key === "Escape") { closeMenus(); closeCampusPanel(); }
    });
  });

  clearFromBtn.addEventListener("click", () => { setSource(null); fromInput.focus(); });
  clearToBtn.addEventListener("click", () => { setDestination(null); toInput.focus(); });
  useMyLocBtn.addEventListener("click", selectCurrentAsSource);

  function buildCampusPanel() {
    campusPanel.replaceChildren();
    const title = document.createElement("div");
    title.className = "campus-panel-title";
    title.textContent = "Inside Campus Locations";
    campusPanel.appendChild(title);

    LOCATIONS.forEach(l => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "campus-opt";
      const ico = document.createElement("span");
      ico.textContent = catIcon(l.category);
      const nm = document.createElement("span");
      nm.textContent = l.name;
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.style.background = catColor(l.category);
      tag.textContent = l.category;
      btn.append(ico, nm, tag);
      btn.addEventListener("click", () => setDestination(locObj(l, { viaInsideCampus: true })));
      campusPanel.appendChild(btn);
    });
  }
  buildCampusPanel();

  insideCampusBtn.addEventListener("click", () => {
    closeMenus();
    const willOpen = campusPanel.hidden;
    campusPanel.hidden = !willOpen;
    insideCampusBtn.setAttribute("aria-expanded", String(willOpen));
  });

  $("#swap").addEventListener("click", () => {
    const tmp = fromLoc;
    setSource(toLoc);
    setDestination(tmp);
  });

  $("#clearRoute").addEventListener("click", () => {
    activeBridge = null;
    routeLayer.clearLayers();
    $("#result").innerHTML = "";
  });

  document.addEventListener("click", e => {
    if (!e.target.closest(".search")) $("#sugg").hidden = true;
    if (!e.target.closest(".dir-field")) { closeMenus(); closeCampusPanel(); }
  });

  const endMarker = (l, t) => L.marker([l.lat, l.lng], {
    icon: L.divIcon({
      className: "",
      html: `<span class="pin" style="background:${t === "A" ? "#16a34a" : "#dc2626"}"></span>`,
      iconSize: [26, 26], iconAnchor: [13, 26]
    }),
    zIndexOffset: 1000
  }).bindTooltip(`${t === "A" ? "Start" : "Destination"}: ${l.name}`, { className: "lbl" });

  function isBridgeRoute(f, t) {
    if (f.viaInsideCampus || t.viaInsideCampus) return true;
    if (f.isCampus && t.isCampus) return true;
    const campusPt = { lat: center[0], lng: center[1] };
    if (f.isCurrent && t.isCampus && Routing.dist(f, campusPt) <= 2000) return true;
    if (t.isCurrent && f.isCampus && Routing.dist(t, campusPt) <= 2000) return true;
    return false;
  }

  async function resolveTypedField(kind) {
    const inp = kind === "from" ? fromInput : toInput;
    const text = inp.value.trim();
    if (!text) return null;
    const campus = matchCampus(text);
    if (campus.length) return locObj(campus[0]);
    try {
      const remote = await queryNominatim(text);
      if (remote.length) return remote[0];
    } catch (_) { /* ignore */ }
    return null;
  }

  function updateActiveBridge() {
    if (!activeBridge || activeBridge.f !== fromLoc || activeBridge.t !== toLoc) return;
    const { f, t, halo, line, mA, mB } = activeBridge;
    const r = Routing.getBridge(f, t);
    halo.setLatLngs(r.coords);
    line.setLatLngs(r.coords);
    if (mA) mA.setLatLng([f.lat, f.lng]);
    if (mB) mB.setLatLng([t.lat, t.lng]);
    $("#result").innerHTML = `<div class="msg ok"><b>${km(r.distance)}</b> · about <b>${mins(r.duration)}</b> walk<br><small>Inside campus dotted bridge (${esc(f.name)} → ${esc(t.name)})</small></div>`;
  }

  async function runDirections() {
    const out = $("#result");
    activeBridge = null;
    routeLayer.clearLayers();

    if (!fromLoc && fromInput.value.trim()) {
      const resolved = await resolveTypedField("from");
      if (resolved) setSource(resolved);
    }
    if (!toLoc && toInput.value.trim()) {
      const resolved = await resolveTypedField("to");
      if (resolved) setDestination(resolved);
    }

    const f = fromLoc;
    const t = toLoc;
    if (!f || !t) {
      out.innerHTML = `<div class="msg warn">Please select both a Source and a Destination.</div>`;
      return;
    }
    if (f.id && t.id && f.id === t.id) {
      out.innerHTML = `<div class="msg warn">Source and destination are the same place.</div>`;
      return;
    }

    if (isBridgeRoute(f, t)) {
      const r = Routing.getBridge(f, t);
      const halo = L.polyline(r.coords, { color: "#ffffff", weight: 8, opacity: 0.8, dashArray: "2, 11", lineCap: "round" }).addTo(routeLayer);
      const bridgeLine = L.polyline(r.coords, { color: "#1b6b3a", weight: 5, opacity: 0.95, dashArray: "2, 11", lineCap: "round" }).addTo(routeLayer);
      const mA = f.isCurrent ? null : endMarker(f, "A").addTo(routeLayer);
      const mB = t.isCurrent ? null : endMarker(t, "B").addTo(routeLayer);
      activeBridge = { f, t, halo, line: bridgeLine, mA, mB };
      const boundsItems = [bridgeLine, ...(mA ? [mA] : []), ...(mB ? [mB] : [])];
      setDrawerOpen(false);
      setTimeout(() => map.fitBounds(L.featureGroup(boundsItems).getBounds().pad(0.25)), isDrawerLayout() ? 260 : 0);
      out.innerHTML = `<div class="msg ok"><b>${km(r.distance)}</b> · about <b>${mins(r.duration)}</b> walk<br><small>Inside campus dotted bridge (${esc(f.name)} → ${esc(t.name)})</small></div>`;
      return;
    }

    out.innerHTML = `<div class="msg">Finding walking path…</div>`;
    const r = await Routing.getRoute(f, t);
    if (r.error) {
      if (!f.isCurrent) routeLayer.addLayer(endMarker(f, "A"));
      if (!t.isCurrent) routeLayer.addLayer(endMarker(t, "B"));
      out.innerHTML = `<div class="msg err">${esc(r.error)}</div>`;
      return;
    }

    const line = L.polyline(r.coords, { color: "#1b6b3a", weight: 6, opacity: 0.9 }).addTo(routeLayer);
    const first = r.coords[0], last = r.coords[r.coords.length - 1];
    const dash = (a, b) => L.polyline([a, b], { color: "#6b7280", weight: 3, dashArray: "4 8" }).bindTooltip("Connector").addTo(routeLayer);
    if (r.gapStart > 1) dash([f.lat, f.lng], first);
    if (r.gapEnd > 1) dash(last, [t.lat, t.lng]);
    const mA = f.isCurrent ? null : endMarker(f, "A").addTo(routeLayer);
    const mB = t.isCurrent ? null : endMarker(t, "B").addTo(routeLayer);
    const boundsItems = [line, ...(mA ? [mA] : []), ...(mB ? [mB] : [])];
    setDrawerOpen(false);
    setTimeout(() => map.fitBounds(L.featureGroup(boundsItems).getBounds().pad(0.2)), isDrawerLayout() ? 260 : 0);

    out.innerHTML = `<div class="msg ok"><b>${km(r.distance)}</b> · about <b>${mins(r.duration)}</b> walk<br><small>${esc(r.source)}</small></div>
      <ol>${r.steps.map(s => `<li>${esc(s.text)}${s.distance ? " (" + km(s.distance) + ")" : ""}</li>`).join("")}</ol>`;
  }

  $("#go").addEventListener("click", runDirections);

  /* ---- OSM coverage check (Overpass) ---- */
  $("#coverage").addEventListener("click", async () => {
    const out = $("#result");
    out.innerHTML = `<div class="msg">Querying OpenStreetMap for paths within 300 m of campus…</div>`;
    osmLayer.clearLayers();
    try {
      const q = `[out:json][timeout:25];way(around:300,${center[0]},${center[1]})[highway];out geom tags;`;
      const j = await (await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: "data=" + encodeURIComponent(q) })).json();
      const ped = ["footway", "path", "pedestrian", "steps", "corridor"], cnt = { pedestrian: 0, "roads/service": 0 };
      j.elements.forEach(w => {
        const isPed = ped.includes(w.tags.highway);
        cnt[isPed ? "pedestrian" : "roads/service"]++;
        L.polyline(w.geometry.map(p => [p.lat, p.lon]), { color: isPed ? "#2563eb" : "#9ca3af", weight: 2, opacity: 0.8 })
          .bindTooltip(`${w.tags.highway}${w.tags.name ? " – " + w.tags.name : ""}`).addTo(osmLayer);
      });
      out.innerHTML = `<div class="msg ${cnt.pedestrian ? "ok" : "warn"}">OSM ways near campus: <b>${cnt.pedestrian}</b> pedestrian paths (blue), <b>${cnt["roads/service"]}</b> roads/service ways (grey), drawn on the map.<br>${cnt.pedestrian ? "Some pedestrian paths are mapped; check they match real campus walkways." : "No mapped internal pedestrian paths found: internal routes will use the dotted campus bridge."}</div>`;
    } catch (e) {
      out.innerHTML = `<div class="msg err">Coverage check failed: ${esc(e.message)}</div>`;
    }
  });

  render();
})();
