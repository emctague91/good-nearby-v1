// Distance tiers for ZIP and device-location search (miles).
export const NEARBY_MAX_MILES = 3;
export const REGIONAL_MAX_MILES = 10;
export const ZIP_PATTERN = /^\\d{5}$/;

export function haversineMiles(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(a));
}

const TIER_ORDER = { IN: 0, NEARBY: 1, REGIONAL: 2 };

// IN = same ZIP, NEARBY = within 3 mi, REGIONAL = >3 to 10 mi.
export function rankByZip(places, zip, center) {
  const ranked = [];
  for (const place of places) {
    const hasCoords = Number.isFinite(place.latitude) && Number.isFinite(place.longitude);
    const distance = hasCoords ? haversineMiles(center.latitude, center.longitude, place.latitude, place.longitude) : null;
    let tier = null;
    if (place.postal_code === zip) tier = "IN";
    else if (distance !== null && distance <= NEARBY_MAX_MILES) tier = "NEARBY";
    else if (distance !== null && distance <= REGIONAL_MAX_MILES) tier = "REGIONAL";
    if (!tier) continue;
    ranked.push({ ...place, tier, distance_miles: distance === null ? null : Math.round(distance * 100) / 100 });
  }
  return ranked.sort((a, b) =>
    TIER_ORDER[a.tier] - TIER_ORDER[b.tier] ||
    (a.distance_miles ?? Infinity) - (b.distance_miles ?? Infinity) ||
    a.name.localeCompare(b.name));
}

// Device location uses the same 3-mile nearby / 3-to-10-mile regional bands.
export function rankByCoordinates(places, center) {
  return places
    .filter((place) => Number.isFinite(place.latitude) && Number.isFinite(place.longitude))
    .map((place) => {
      const distance = haversineMiles(center.latitude, center.longitude, place.latitude, place.longitude);
      const tier = distance <= NEARBY_MAX_MILES ? "NEARBY" : distance <= REGIONAL_MAX_MILES ? "REGIONAL" : null;
      return tier ? { ...place, tier, distance_miles: Math.round(distance * 100) / 100 } : null;
    })
    .filter(Boolean)
    .sort((a, b) =>
      TIER_ORDER[a.tier] - TIER_ORDER[b.tier] ||
      a.distance_miles - b.distance_miles ||
      a.name.localeCompare(b.name));
}
