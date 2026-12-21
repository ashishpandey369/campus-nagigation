/* routing.js — walking routes.
 * 1) Online pedestrian routing on OpenStreetMap data (default: OSM community foot server, no key;
 *    optional OpenRouteService if a key is saved in this browser's localStorage "ors_key").
 * 2) Fallback: editable verified graph + Dijkstra (below). Nothing is ever invented.
 * NOTE: never hardcode a private key here. For a public deployment, proxy ORS through a small backend. */
(function () {
  const WALK_SPEED = 1.34; // m/s, used only for the local verified graph
  const GAP_LIMIT = 30;    // m: endpoint farther than this from a mapped path => "internal path missing"

  /* ---- Editable fallback graph. Add ONLY surveyed junctions / verified edges. ----
   * junctions: { id:"J01", lat:.., lng:.. }
   * edges:     { a:"L01", b:"J01" }  (weight = haversine distance, or set length:<metres>)  */
  const GRAPH = { junctions: [], edges: [] };

  const rad = d => d * Math.PI / 180;
  function dist(a, b) {
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
  }

  function dijkstra(nodes, edges, src, dst) {
    const adj = {}; Object.keys(nodes).forEach(k => adj[k] = []);
    edges.forEach(e => {
      if (!nodes[e.a] || !nodes[e.b]) return;
      const w = e.length || dist(nodes[e.a], nodes[e.b]);
      adj[e.a].push([e.b, w]); adj[e.b].push([e.a, w]);
    });
    const d = {}, prev = {}, done = new Set();
    Object.keys(nodes).forEach(k => d[k] = Infinity); d[src] = 0;
    while (true) {
      let u = null;
      for (const k in d) if (!done.has(k) && (u === null || d[k] < d[u])) u = k;
      if (u === null || d[u] === Infinity) break;
      if (u === dst) break;
      done.add(u);
      adj[u].forEach(([v, w]) => { if (d[u] + w < d[v]) { d[v] = d[u] + w; prev[v] = u; } });
    }
    if (d[dst] === Infinity) return null;
    const path = []; for (let n = dst; n; n = prev[n]) path.unshift(n);
    return { path, distance: d[dst] };
  }

  function localRoute(from, to) {
    if (!from.id || !to.id) return null;
    const nodes = {};
    LOCATIONS.forEach(l => nodes[l.id] = l);
    GRAPH.junctions.forEach(j => nodes[j.id] = j);
    const r = dijkstra(nodes, GRAPH.edges, from.id, to.id);
    if (!r) return null;
    return {
      mode: "path",
      source: "Verified campus graph (Dijkstra)",
      coords: r.path.map(id => [nodes[id].lat, nodes[id].lng]),
      distance: r.distance, duration: r.distance / WALK_SPEED,
      steps: r.path.slice(1).map((id, i) => ({
        text: `Walk to ${nodes[id].name || "junction " + id}`, distance: dist(nodes[r.path[i]], nodes[id]) })),
      gapStart: 0, gapEnd: 0
    };
  }

  function getBridge(from, to) {
    const distance = dist(from, to);
    return {
      mode: "bridge",
      source: "Inside campus bridge (direct line)",
      coords: [[from.lat, from.lng], [to.lat, to.lng]],
      distance,
      duration: distance / WALK_SPEED,
      steps: [
        { text: `Head directly from ${from.name || "Source"} toward ${to.name || "Destination"}`, distance }
      ],
      gapStart: 0,
      gapEnd: 0
    };
  }

  async function onlineRoute(from, to) {
    const key = localStorage.getItem("ors_key");
    let coords, distance, duration, steps, source;
    if (key) {
      const res = await fetch("https://api.openrouteservice.org/v2/directions/foot-walking/geojson", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: key },
        body: JSON.stringify({ coordinates: [[from.lng, from.lat], [to.lng, to.lat]] })
      });
      if (!res.ok) throw new Error("OpenRouteService returned " + res.status + " (no route or bad key)");
      const f = (await res.json()).features[0];
      coords = f.geometry.coordinates.map(c => [c[1], c[0]]);
      distance = f.properties.summary.distance; duration = f.properties.summary.duration;
      steps = f.properties.segments[0].steps.map(s => ({ text: s.instruction, distance: s.distance }));
      source = "OpenRouteService (foot-walking, OSM data)";
    } else {
      const url = `https://routing.openstreetmap.de/routed-foot/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson&steps=true`;
      const res = await fetch(url);
      if (!res.ok) throw new Error("Routing server returned " + res.status);
      const j = await res.json();
      if (j.code !== "Ok" || !j.routes.length) throw new Error("No pedestrian route found in OSM data");
      const r = j.routes[0];
      coords = r.geometry.coordinates.map(c => [c[1], c[0]]);
      distance = r.distance; duration = r.duration;
      steps = r.legs[0].steps.map(s => {
        const m = s.maneuver, nm = s.name ? " onto " + s.name : "";
        const text = m.type === "depart" ? "Start walking" + nm :
                     m.type === "arrive" ? "Arrive at destination" :
                     (m.type === "turn" ? "Turn " : "Continue ") + (m.modifier || "") + nm;
        return { text: text.replace(/\s+/g, " ").trim(), distance: s.distance };
      });
      source = "OSM community pedestrian router";
    }
    return { source, coords, distance, duration, steps,
      gapStart: dist(from, { lat: coords[0][0], lng: coords[0][1] }),
      gapEnd: dist(to, { lat: coords[coords.length - 1][0], lng: coords[coords.length - 1][1] }) };
  }

  async function getRoute(from, to) {
    let err = "";
    try { return await onlineRoute(from, to); } catch (e) { err = e.message; }
    const local = localRoute(from, to);
    if (local) return local;
    return { error: `No verified route available. Online routing: ${err}. The local campus graph has no connected path between these locations yet.` };
  }

  window.Routing = { getRoute, getBridge, dijkstra, localRoute, dist, GRAPH, GAP_LIMIT };
})();
