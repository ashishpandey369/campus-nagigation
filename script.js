/* script.js — UI, map, search, filters, directions. */
(function () {
  const $ = s => document.querySelector(s);
  const state = { cat: "All", q: "", sel: null };
  const markers = {}, group = L.layerGroup(), routeLayer = L.layerGroup(), osmLayer = L.layerGroup();
  const center = [LOCATIONS.reduce((s, l) => s + l.lat, 0) / LOCATIONS.length, LOCATIONS.reduce((s, l) => s + l.lng, 0) / LOCATIONS.length];
  const ZOOM = 17;

  const map = L.map("map", { zoomControl: false }).setView(center, ZOOM);
  L.control.zoom({ position: "bottomright" }).addTo(map);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap contributors" }).addTo(map);
  group.addTo(map); routeLayer.addTo(map); osmLayer.addTo(map);

  const catColor = c => (CATEGORIES[c] || CATEGORIES["Other Facilities"]).color;
  const byId = id => LOCATIONS.find(l => l.id === id);
  const km = m => m >= 1000 ? (m / 1000).toFixed(2) + " km" : Math.round(m) + " m";
  const mins = s => Math.max(1, Math.round(s / 60)) + " min";

  /* ---- markers ---- */
  const icon = (l, sel) => L.divIcon({ className: "", iconSize: [26, 26], iconAnchor: [13, 26], popupAnchor: [0, -26],
    html: `<span class="pin ${sel ? "sel" : ""}" style="background:${catColor(l.category)}"></span>` });
  const popupHtml = l => `<div class="popup"><h3>${l.name}</h3><small>${l.category}</small><br>
    📍 ${l.lat}, ${l.lng}<br>${l.description}<br>
    <button onclick="window.dirTo('${l.id}')">Get Directions</button></div>`;
  LOCATIONS.forEach(l => { markers[l.id] = L.marker([l.lat, l.lng], { icon: icon(l) }).bindPopup(popupHtml(l)); markers[l.id].on("click", () => select(l.id, false)); });

  /* ---- filtering / list ---- */
  function visible() {
    const q = state.q.trim().toLowerCase();
    return LOCATIONS.filter(l => (state.cat === "All" || l.category === state.cat) &&
      (!q || (l.name + l.category + l.description).toLowerCase().includes(q)));
  }
  function render() {
    const v = visible();
    group.clearLayers(); v.forEach(l => group.addLayer(markers[l.id]));
    $("#list").innerHTML = v.length ? v.map(l => `
      <div class="card ${l.id === state.sel ? "active" : ""}" data-id="${l.id}">
        <div class="thumb">${l.photo ? `<img src="${l.photo}" alt="${l.name}">` : CATEGORIES[l.category].icon}</div>
        <div><h3>${l.name}</h3><span class="tag" style="background:${catColor(l.category)}">${l.category}</span>
        <p>${l.description}</p><button data-id="${l.id}">View on Map</button></div></div>`).join("")
      : `<div class="msg warn">No surveyed locations in "${state.cat}"${state.q ? ` matching "${state.q}"` : ""} yet. Add them in locations.js.</div>`;
  }
  $("#list").addEventListener("click", e => { const c = e.target.closest(".card"); if (c) { select(c.dataset.id, true); $("#sidebar").classList.remove("open"); } });

  $("#filters").innerHTML = ["All", ...Object.keys(CATEGORIES)].map(c => `<button data-c="${c}" class="${c === "All" ? "on" : ""}">${c}</button>`).join("");
  $("#filters").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    state.cat = b.dataset.c;
    document.querySelectorAll("#filters button").forEach(x => x.classList.toggle("on", x === b)); render();
  });

  function select(id, fly) {
    if (state.sel && markers[state.sel]) markers[state.sel].setIcon(icon(byId(state.sel)));
    state.sel = id; const l = byId(id);
    if (!group.hasLayer(markers[id])) group.addLayer(markers[id]);
    markers[id].setIcon(icon(l, true));
    if (fly) map.flyTo([l.lat, l.lng], 19, { duration: .8 });
    markers[id].openPopup(); render();
  }

  /* ---- search + autocomplete ---- */
  $("#search").addEventListener("input", e => {
    state.q = e.target.value; $("#clearSearch").hidden = !state.q; render();
    const m = state.q ? visible().slice(0, 5) : [];
    $("#sugg").hidden = !m.length;
    $("#sugg").innerHTML = m.map(l => `<li data-id="${l.id}">${l.name} <small>· ${l.category}</small></li>`).join("");
  });
  $("#sugg").addEventListener("click", e => { const li = e.target.closest("li"); if (li) { $("#sugg").hidden = true; select(li.dataset.id, true); } });
  $("#clearSearch").onclick = () => { $("#search").value = ""; state.q = ""; $("#clearSearch").hidden = true; $("#sugg").hidden = true; render(); };
  document.addEventListener("click", e => { if (!e.target.closest(".search")) $("#sugg").hidden = true; });

  /* ---- map controls ---- */
  $("#reset").onclick = () => { map.setView(center, ZOOM); markers[state.sel] && markers[state.sel].closePopup(); };
  let me;
  $("#locate").onclick = () => map.locate({ setView: true, maxZoom: 18 });
  map.on("locationfound", e => { me && me.remove(); me = L.circleMarker(e.latlng, { radius: 8, color: "#fff", weight: 3, fillColor: "#2563eb", fillOpacity: 1 }).addTo(map).bindPopup("You are here").openPopup(); });
  map.on("locationerror", () => alert("Could not get your location. Please allow location access in the browser."));
  $("#menuBtn").onclick = () => { $("#sidebar").classList.toggle("open"); setTimeout(() => map.invalidateSize(), 300); };
  $("#settingsBtn").onclick = () => {
    const k = prompt("Optional: OpenRouteService API key (stored only in this browser). Leave empty to use the free OSM router; type 'clear' to remove.", "");
    if (k === null) return; if (k.trim().toLowerCase() === "clear") localStorage.removeItem("ors_key"); else if (k.trim()) localStorage.setItem("ors_key", k.trim());
  };

  /* ---- directions ---- */
  const opts = LOCATIONS.map(l => `<option value="${l.id}">${l.name}</option>`).join("");
  $("#from").innerHTML = `<option value="">Starting location…</option>` + opts;
  $("#to").innerHTML = `<option value="">Destination…</option>` + opts;
  window.dirTo = id => { $("#to").value = id; $("#sidebar").classList.add("open"); $("#sidebar").scrollTo(0, 0); };
  $("#swap").onclick = () => { const a = $("#from").value; $("#from").value = $("#to").value; $("#to").value = a; };
  $("#clearRoute").onclick = () => { routeLayer.clearLayers(); $("#result").innerHTML = ""; };

  const endMarker = (l, t) => L.marker([l.lat, l.lng], { icon: L.divIcon({ className: "", html: `<span class="pin" style="background:${t === "A" ? "#16a34a" : "#dc2626"}"></span>`, iconSize: [26, 26], iconAnchor: [13, 26] }), zIndexOffset: 1000 }).bindTooltip(`${t === "A" ? "Start" : "Destination"}: ${l.name}`, { className: "lbl" });

  $("#go").onclick = async () => {
    const f = byId($("#from").value), t = byId($("#to").value), out = $("#result");
    routeLayer.clearLayers();
    if (!f || !t) return out.innerHTML = `<div class="msg warn">Please choose both a starting location and a destination.</div>`;
    if (f.id === t.id) return out.innerHTML = `<div class="msg warn">Start and destination are the same place.</div>`;
    out.innerHTML = `<div class="msg">Finding walking route…</div>`;
    const r = await Routing.getRoute(f, t);
    if (r.error) { routeLayer.addLayer(endMarker(f, "A")).addLayer(endMarker(t, "B")); return out.innerHTML = `<div class="msg err">${r.error}</div>`; }

    const line = L.polyline(r.coords, { color: "#1b6b3a", weight: 6, opacity: .9 }).addTo(routeLayer);
    const first = r.coords[0], last = r.coords[r.coords.length - 1];
    const dash = (a, b) => L.polyline([a, b], { color: "#6b7280", weight: 3, dashArray: "4 8" }).bindTooltip("Not a verified path").addTo(routeLayer);
    if (r.gapStart > 1) dash([f.lat, f.lng], first);
    if (r.gapEnd > 1) dash(last, [t.lat, t.lng]);
    routeLayer.addLayer(endMarker(f, "A")).addLayer(endMarker(t, "B"));
    map.fitBounds(L.featureGroup([line, markers[f.id], markers[t.id]]).getBounds().pad(.2));

    let warn = "";
    if (r.gapStart > Routing.GAP_LIMIT || r.gapEnd > Routing.GAP_LIMIT)
      warn = `<div class="msg warn"><b>Internal paths not mapped.</b> ${r.gapStart > Routing.GAP_LIMIT ? f.name + " is " + km(r.gapStart) + " from the nearest mapped pedestrian path. " : ""}${r.gapEnd > Routing.GAP_LIMIT ? t.name + " is " + km(r.gapEnd) + " from the nearest mapped pedestrian path. " : ""}The green line follows <i>external/mapped</i> paths only; dashed grey gaps are <b>not</b> verified walking paths and are excluded from the totals. Survey the internal paths and add them to the graph in routing.js.</div>`;
    out.innerHTML = `<div class="msg ok"><b>${km(r.distance)}</b> · about <b>${mins(r.duration)}</b> walk<br><small>${r.source}</small></div>${warn}
      <ol>${r.steps.map(s => `<li>${s.text}${s.distance ? " (" + km(s.distance) + ")" : ""}</li>`).join("")}</ol>`;
  };

  /* ---- OSM coverage check (Overpass) ---- */
  $("#coverage").onclick = async () => {
    const out = $("#result"); out.innerHTML = `<div class="msg">Querying OpenStreetMap for paths within 300 m of campus…</div>`; osmLayer.clearLayers();
    try {
      const q = `[out:json][timeout:25];way(around:300,${center[0]},${center[1]})[highway];out geom tags;`;
      const j = await (await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: "data=" + encodeURIComponent(q) })).json();
      const ped = ["footway", "path", "pedestrian", "steps", "corridor"], cnt = { pedestrian: 0, "roads/service": 0 };
      j.elements.forEach(w => {
        const isPed = ped.includes(w.tags.highway); cnt[isPed ? "pedestrian" : "roads/service"]++;
        L.polyline(w.geometry.map(p => [p.lat, p.lon]), { color: isPed ? "#2563eb" : "#9ca3af", weight: 2, opacity: .8 }).bindTooltip(`${w.tags.highway}${w.tags.name ? " – " + w.tags.name : ""}`).addTo(osmLayer);
      });
      out.innerHTML = `<div class="msg ${cnt.pedestrian ? "ok" : "warn"}">OSM ways near campus: <b>${cnt.pedestrian}</b> pedestrian paths (blue), <b>${cnt["roads/service"]}</b> roads/service ways (grey), drawn on the map.<br>${cnt.pedestrian ? "Some pedestrian paths are mapped; check they match real campus walkways." : "No mapped internal pedestrian paths found: internal routes will be incomplete until surveyed."}</div>`;
    } catch (e) { out.innerHTML = `<div class="msg err">Coverage check failed: ${e.message}</div>`; }
  };

  render();
})();
