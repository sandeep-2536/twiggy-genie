/**
 * Haversine distance in kilometers between two lat/lng points.
 */
export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/**
 * Indian metro traffic travel time model (~17 km/h avg + 3 min pickup handoff).
 */
export function computeTravelMinutes(distanceKm: number): number {
  return Math.max(5, Math.round(distanceKm * 3.5 + 3));
}

export function computeEtaMinutes(
  prepMinutes: number,
  distanceKm: number
): number {
  return Math.round(prepMinutes + computeTravelMinutes(distanceKm));
}
