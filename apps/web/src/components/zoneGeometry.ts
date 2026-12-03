import type { DeliveryZone, GeoPoint, ZonePoint } from "../api/queries";

const MOSCOW_CENTER: GeoPoint = { latitude: 55.7558, longitude: 37.6176 };

/** Проверка, лежит ли точка на отрезке [a, b] с небольшим допуском. */
function onSegment(point: GeoPoint, a: ZonePoint, b: ZonePoint): boolean {
  const eps = 1e-7;
  const cross =
    (point.latitude - a.latitude) * (b.longitude - a.longitude) -
    (point.longitude - a.longitude) * (b.latitude - a.latitude);
  if (Math.abs(cross) > eps) return false;
  const minLat = Math.min(a.latitude, b.latitude) - eps;
  const maxLat = Math.max(a.latitude, b.latitude) + eps;
  const minLon = Math.min(a.longitude, b.longitude) - eps;
  const maxLon = Math.max(a.longitude, b.longitude) + eps;
  return (
    point.latitude >= minLat &&
    point.latitude <= maxLat &&
    point.longitude >= minLon &&
    point.longitude <= maxLon
  );
}

/** Проверка попадания точки внутрь контура зоны доставки (ray casting + граница). */
export function pointInRing(point: GeoPoint, ring: readonly ZonePoint[]): boolean {
  if (ring.length < 3) return false;

  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (onSegment(point, a, b)) return true;

    const intersects =
      a.latitude > point.latitude !== b.latitude > point.latitude &&
      point.longitude <
        ((b.longitude - a.longitude) * (point.latitude - a.latitude)) / (b.latitude - a.latitude) +
          a.longitude;
    if (intersects) inside = !inside;
  }
  return inside;
}

/** Лучшая активная зона для точки (как на сервере — самая дешёвая доставка). */
export function findMatchingZone(
  point: GeoPoint,
  zones: readonly DeliveryZone[],
): DeliveryZone | null {
  const active = zones.filter((zone) => zone.isActive && pointInRing(point, zone.ring));
  if (active.length === 0) return null;
  active.sort((a, b) => a.deliveryFee - b.deliveryFee);
  return active[0];
}

/**
 * Зона «Доставка везде» (сетевой общепит): охватывает весь город и область,
 * поэтому на неё не нужно отдалять карту до масштаба всей страны.
 */
export function isCityWideZone(zone: DeliveryZone): boolean {
  if (zone.ring.length < 3) return false;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const point of zone.ring) {
    if (point.latitude < minLat) minLat = point.latitude;
    if (point.latitude > maxLat) maxLat = point.latitude;
    if (point.longitude < minLon) minLon = point.longitude;
    if (point.longitude > maxLon) maxLon = point.longitude;
  }
  return maxLat - minLat > 1.2 || maxLon - minLon > 1.8;
}

/** Есть ли у ресторана локальные (ограниченные) зоны доставки. */
export function hasRestrictedZones(zones: readonly DeliveryZone[]): boolean {
  const active = zones.filter((zone) => zone.isActive);
  return active.length > 0 && !active.some(isCityWideZone);
}

/** Примерный центр активных зон ресторана (для быстрого выбора точки внутри зоны). */
export function zoneCenter(zones: readonly DeliveryZone[]): GeoPoint {
  const active = zones.filter((zone) => zone.isActive);
  const first = active.find((zone) => !isCityWideZone(zone));
  if (!first || first.ring.length === 0) return MOSCOW_CENTER;

  const unique =
    first.ring.length > 1 &&
    first.ring[0].latitude === first.ring[first.ring.length - 1].latitude &&
    first.ring[0].longitude === first.ring[first.ring.length - 1].longitude
      ? first.ring.slice(0, -1)
      : first.ring;

  const sum = unique.reduce(
    (acc, point) => ({
      latitude: acc.latitude + point.latitude,
      longitude: acc.longitude + point.longitude,
    }),
    { latitude: 0, longitude: 0 },
  );
  return {
    latitude: sum.latitude / unique.length,
    longitude: sum.longitude / unique.length,
  };
}

/** Все вершины ограниченных зон — для подгонки масштаба карты. */
export function restrictedZonePoints(zones: readonly DeliveryZone[]): GeoPoint[] {
  return zones
    .filter((zone) => zone.isActive && !isCityWideZone(zone))
    .flatMap((zone) => zone.ring);
}
