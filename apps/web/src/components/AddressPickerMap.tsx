import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { MapContainer, Marker, Polygon, TileLayer, useMap, useMapEvents } from "react-leaflet";
import type { DeliveryZone, GeoPoint } from "../api/queries";
import { isCityWideZone, restrictedZonePoints } from "./zoneGeometry";

const MOSCOW: [number, number] = [55.7558, 37.6176];

const validPinIcon = L.divIcon({
  className: "address-pin address-pin--ok",
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

const invalidPinIcon = L.divIcon({
  className: "address-pin address-pin--outside",
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

interface Props {
  selected: GeoPoint | null;
  zones: DeliveryZone[];
  isRestricted: boolean;
  isInsideZone: boolean;
  onPick: (point: GeoPoint) => void;
}

function ClickHandler({ onPick }: { onPick: (point: GeoPoint) => void }) {
  useMapEvents({
    click: (event) => {
      onPick({ latitude: event.latlng.lat, longitude: event.latlng.lng });
    },
  });
  return null;
}

/**
 * Пересчитывает размер карты внутри HTML <dialog> и аккуратно наводит
 * камеру на зелёную зону доставки или выбранную точку.
 */
function MapViewport({
  selected,
  zones,
  isRestricted,
}: {
  selected: GeoPoint | null;
  zones: DeliveryZone[];
  isRestricted: boolean;
}) {
  const map = useMap();
  const fittedZoneKey = useRef<string>("");
  const prevSelectedKey = useRef<string>("");

  const zonePoints = useMemo(() => restrictedZonePoints(zones), [zones]);
  const zoneKey = useMemo(
    () =>
      zones
        .filter((z) => z.isActive)
        .map((z) => z.id)
        .sort()
        .join(","),
    [zones],
  );

  // Внутри <dialog> Leaflet может померить нулевую высоту на первом кадре.
  useEffect(() => {
    const refresh = () => map.invalidateSize({ animate: false });
    const frame = window.requestAnimationFrame(refresh);
    const timer = window.setTimeout(refresh, 120);
    const container = map.getContainer();
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => refresh()) : null;
    observer?.observe(container);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      observer?.disconnect();
    };
  }, [map]);

  // Показываем всю зелёную зону доставки ресторана, когда зоны загрузились.
  useEffect(() => {
    if (!isRestricted || zonePoints.length < 3 || fittedZoneKey.current === zoneKey) return;
    fittedZoneKey.current = zoneKey;
    const bounds = L.latLngBounds(zonePoints.map((p) => [p.latitude, p.longitude]));
    map.invalidateSize({ animate: false });
    map.fitBounds(bounds, { padding: [26, 26], maxZoom: 14 });
  }, [isRestricted, zonePoints, zoneKey, map]);

  // При выборе адреса поиском или быстрой кнопкой — плавно наводим карту.
  useEffect(() => {
    if (!selected) return;
    const key = `${selected.latitude.toFixed(5)},${selected.longitude.toFixed(5)}`;
    if (prevSelectedKey.current === key) return;
    const firstRender = prevSelectedKey.current === "";
    prevSelectedKey.current = key;

    // Если открыли карту с ограниченной зоной — приоритет у границ зелёной зоны.
    if (firstRender && isRestricted && zonePoints.length >= 3) return;

    const target: [number, number] = [selected.latitude, selected.longitude];
    if (!map.getBounds().contains(target) || firstRender) {
      map.setView(target, Math.max(map.getZoom(), 13), { animate: !firstRender });
    }
  }, [selected, isRestricted, zonePoints.length, map]);

  return null;
}

export default function AddressPickerMap({
  selected,
  zones,
  isRestricted,
  isInsideZone,
  onPick,
}: Props) {
  const activeZones = useMemo(() => zones.filter((zone) => zone.isActive), [zones]);
  const initialCenter: [number, number] = selected
    ? [selected.latitude, selected.longitude]
    : MOSCOW;

  return (
    <div className="address-map-wrap">
      <MapContainer center={initialCenter} zoom={selected ? 13 : 11} className="map map--picker">
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <MapViewport selected={selected} zones={activeZones} isRestricted={isRestricted} />
        <ClickHandler onPick={onPick} />

        {activeZones.map((zone) => {
          const wide = isCityWideZone(zone);
          return (
            <Polygon
              key={zone.id}
              positions={zone.ring.map((p) => [p.latitude, p.longitude])}
              interactive={false}
              pathOptions={
                wide
                  ? {
                      color: "#22c55e",
                      weight: 2,
                      fillColor: "#22c55e",
                      fillOpacity: 0.1,
                    }
                  : {
                      color: "#16a34a",
                      weight: 2.5,
                      fillColor: "#22c55e",
                      fillOpacity: 0.28,
                    }
              }
            />
          );
        })}

        {selected && (
          <Marker
            position={[selected.latitude, selected.longitude]}
            icon={isInsideZone ? validPinIcon : invalidPinIcon}
            draggable
            eventHandlers={{
              dragend: (event) => {
                const { lat, lng } = (event.target as L.Marker).getLatLng();
                onPick({ latitude: lat, longitude: lng });
              },
            }}
          />
        )}
      </MapContainer>

      {activeZones.length > 0 && (
        <div className="address-map-legend" aria-hidden="true">
          <span className="address-map-legend__swatch" />
          <span>{isRestricted ? "Зелёная зона доставки" : "Доставляет везде"}</span>
        </div>
      )}
    </div>
  );
}
