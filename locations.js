/* locations.js — editable campus database.
 * Coordinates below are the surveyed values supplied by the project team. Do not alter them.
 * To add a facility: append an object to LOCATIONS (only with surveyed coordinates). */
window.CATEGORIES = {
  "Academic Blocks":  { color: "#2563eb", icon: "🏛️" },
  "Laboratories":     { color: "#7c3aed", icon: "🔬" },
  "Canteen":          { color: "#ea580c", icon: "🍽️" },
  "Hostel":           { color: "#0d9488", icon: "🏠" },
  "Sports":           { color: "#dc2626", icon: "🏋️" },
  "Other Facilities": { color: "#64748b", icon: "📍" }
};
window.LOCATIONS = [
  { id: "L01", name: "Thalashree Canteen", category: "Canteen", lat: 12.892505, lng: 77.464685, description: "Canteen on the campus.", photo: null },
  { id: "L02", name: "Engineering Gym",    category: "Sports",  lat: 12.892245, lng: 77.464564, description: "Gym facility for engineering students.", photo: null },
  { id: "L03", name: "College Canteen",    category: "Canteen", lat: 12.891281, lng: 77.466022, description: "Main college canteen.", photo: null },
  { id: "L04", name: "Xerox",              category: "Other Facilities", lat: 12.891390, lng: 77.466037, description: "Xerox / photocopy service.", photo: null },
  { id: "L05", name: "Boys Mess",          category: "Canteen", lat: 12.891718, lng: 77.463694, description: "Mess for boys hostel residents.", photo: null },
  { id: "L06", name: "Girls Mess",         category: "Canteen", lat: 12.893477, lng: 77.4638305, description: "Mess for girls hostel residents.", photo: null },
  { id: "L07", name: "ACS Boys Hostel",    category: "Hostel",  lat: 12.890869, lng: 77.465458, description: "Boys hostel.", photo: null }
];
// `photo`: set to an image path (e.g. "img/xerox.jpg") when real photographs are available.
