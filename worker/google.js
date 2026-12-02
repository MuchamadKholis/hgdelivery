// Integrasi Google Maps Platform.
// - GOOGLE_MAPS_BROWSER_KEY : key publik untuk peta & pencarian alamat di browser (batasi ke domain aplikasi).
// - GOOGLE_MAPS_SERVER_KEY  : key server untuk hitung jarak (Routes API). Kalau tidak diisi, dipakai key browser.
// Semua opsional: tanpa key, aplikasi tetap memakai OpenStreetMap + OSRM seperti sebelumnya.

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

export function mapsConfig(env) {
  const key = String(env.GOOGLE_MAPS_BROWSER_KEY || "").trim();
  return json({ provider: key ? "google" : "osm", browser_key: key || null });
}

// Dekode encoded polyline Google menjadi GeoJSON LineString ([lng, lat]).
export function decodePolyline(str) {
  const pts = []; let i = 0, lat = 0, lng = 0;
  while (i < str.length) {
    for (const axis of [0, 1]) {
      let shift = 0, result = 0, b;
      do { b = str.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20 && i <= str.length);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 0) lat += d; else lng += d;
    }
    pts.push([lng / 1e5, lat / 1e5]);
  }
  return { type: "LineString", coordinates: pts };
}

async function computeRoute(key, b, travelMode) {
  const r = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": "routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline"
    },
    body: JSON.stringify({
      origin: { location: { latLng: { latitude: b.pickup_lat, longitude: b.pickup_lng } } },
      destination: { location: { latLng: { latitude: b.destination_lat, longitude: b.destination_lng } } },
      travelMode,
      ...(travelMode === "DRIVE" ? { routingPreference: "TRAFFIC_UNAWARE" } : {}),
      languageCode: "id", regionCode: "ID", units: "METRIC"
    })
  });
  const d = await r.json().catch(() => null);
  const route = d?.routes?.[0];
  if (!r.ok || !route?.distanceMeters) {
    console.error("GOOGLE_ROUTE_FAILED", travelMode, r.status, String(d?.error?.message || "no route").slice(0, 240));
    return null;
  }
  return {
    distance: route.distanceMeters,
    duration: parseInt(String(route.duration || "0").replace("s", ""), 10) || 0,
    geometry: route.polyline?.encodedPolyline ? decodePolyline(route.polyline.encodedPolyline) : null
  };
}

// Motor & HG Send pakai rute roda dua; mobil pakai rute mobil. Kalau roda dua tidak tersedia, coba rute mobil.
export async function googleRoute(env, b) {
  const key = String(env.GOOGLE_MAPS_SERVER_KEY || env.GOOGLE_MAPS_BROWSER_KEY || "").trim();
  if (!key) return null;
  const car = b?.type === "RIDE" && b?.vehicle === "Mobil";
  try {
    let res = await computeRoute(key, b, car ? "DRIVE" : "TWO_WHEELER");
    if (!res && !car) res = await computeRoute(key, b, "DRIVE");
    if (res && !res.geometry) res.geometry = { type: "LineString", coordinates: [[b.pickup_lng, b.pickup_lat], [b.destination_lng, b.destination_lat]] };
    return res;
  } catch (e) {
    console.error("GOOGLE_ROUTE_NETWORK_FAILED", String(e));
    return null;
  }
}
