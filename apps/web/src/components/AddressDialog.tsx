import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@apollo/client";
import {
  RESTAURANT,
  RESTAURANT_DELIVERY_ZONES,
  type DeliveryZone,
  type GeoPoint,
  type RestaurantSummary,
} from "../api/queries";
import type { Address } from "../pages/address";
import { FoodIcon } from "./FoodIcon";
import { formatDelivery, formatMoney } from "./money";
import { findMatchingZone, hasRestrictedZones, isCityWideZone, zoneCenter } from "./zoneGeometry";

const AddressPickerMap = lazy(() => import("./AddressPickerMap"));

/** Несколько заранее заданных адресов по Москве для быстрого выбора. */
const SAMPLE_ADDRESSES: Address[] = [
  { label: "Тверская, центр", latitude: 55.7615, longitude: 37.6094 },
  { label: "Арбат", latitude: 55.7494, longitude: 37.5914 },
  { label: "Сокольники", latitude: 55.7887, longitude: 37.6799 },
  { label: "Университет", latitude: 55.6925, longitude: 37.5346 },
];

export interface AddressRestaurantContext {
  id: string;
  name?: string | null;
}

/** Поиск адреса по названию (OpenStreetMap Nominatim с приоритетом Москвы). */
async function geocode(query: string, signal: AbortSignal): Promise<Address | null> {
  const url =
    "https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=ru" +
    "&viewbox=37.1,56.1,38.2,55.4&q=" +
    encodeURIComponent(query);

  const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) return null;

  const [found] = (await response.json()) as Array<{
    lat: string;
    lon: string;
    display_name: string;
  }>;

  return found
    ? {
        label: found.display_name.split(",").slice(0, 3).join(", "),
        latitude: Number(found.lat),
        longitude: Number(found.lon),
      }
    : null;
}

/** Определение названия улицы и дома по координатам клика на карте. */
async function reverseGeocode(point: GeoPoint, signal: AbortSignal): Promise<string | null> {
  const url =
    `https://nominatim.openstreetmap.org/reverse?format=json&accept-language=ru` +
    `&lat=${point.latitude}&lon=${point.longitude}`;
  const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) return null;

  const data = (await response.json()) as {
    display_name?: string;
    address?: {
      road?: string;
      house_number?: string;
      suburb?: string;
      city_district?: string;
      city?: string;
      town?: string;
    };
  };

  const parts: string[] = [];
  if (data.address?.road) {
    parts.push(
      data.address.house_number
        ? `${data.address.road}, ${data.address.house_number}`
        : data.address.road,
    );
  }
  const district = data.address?.suburb ?? data.address?.city_district;
  const city = data.address?.city ?? data.address?.town;
  if (district && !parts.includes(district)) parts.push(district);
  if (city && !parts.includes(city)) parts.push(city);

  if (parts.length > 0) return parts.join(", ");
  if (data.display_name) return data.display_name.split(",").slice(0, 3).join(", ");
  return null;
}

function fallbackLabel(point: GeoPoint): string {
  return `Москва (${point.latitude.toFixed(4)}, ${point.longitude.toFixed(4)})`;
}

export function AddressDialog({
  address,
  restaurant,
  onChoose,
  onClose,
}: {
  address: Address | null;
  restaurant?: AddressRestaurantContext | null;
  onChoose: (next: Address | null) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pendingSearch = useRef<AbortController>();
  const pendingReverse = useRef<AbortController>();

  useEffect(() => {
    dialog.current?.showModal();
    return () => {
      pendingSearch.current?.abort();
      pendingReverse.current?.abort();
    };
  }, []);

  const [draft, setDraft] = useState<Address | null>(address);
  const [query, setQuery] = useState(address?.label ?? "");
  const [searching, setSearching] = useState(false);
  const [resolvingPin, setResolvingPin] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const restaurantId = restaurant?.id ?? null;

  const zonesQuery = useQuery<{ restaurantDeliveryZones: DeliveryZone[] }>(
    RESTAURANT_DELIVERY_ZONES,
    {
      variables: { restaurantId: restaurantId ?? "" },
      skip: !restaurantId,
    },
  );

  const restaurantQuery = useQuery<{ restaurant: RestaurantSummary | null }>(RESTAURANT, {
    variables: { id: restaurantId ?? "" },
    skip: !restaurantId || !!restaurant?.name,
  });

  const restaurantName =
    restaurant?.name ?? restaurantQuery.data?.restaurant?.name ?? "этого ресторана";

  const zones = useMemo(
    () => (zonesQuery.data?.restaurantDeliveryZones ?? []).filter((zone) => zone.isActive),
    [zonesQuery.data],
  );
  const isCityWide = useMemo(() => zones.some(isCityWideZone), [zones]);
  const isRestricted = useMemo(() => hasRestrictedZones(zones), [zones]);
  const matchingZone = useMemo(
    () => (draft && zones.length > 0 ? findMatchingZone(draft, zones) : null),
    [draft, zones],
  );

  const zonesReady = !!restaurantId && !zonesQuery.loading && !zonesQuery.error;
  const noActiveZones = zonesReady && zones.length === 0;
  const outsideZone = zonesReady && isRestricted && !!draft && !matchingZone;
  const isInsideZone = !restaurantId || !isRestricted || !!matchingZone;

  const pickOnMap = (point: GeoPoint) => {
    pendingReverse.current?.abort();
    const request = new AbortController();
    pendingReverse.current = request;

    const initialLabel = fallbackLabel(point);
    setDraft({ label: initialLabel, latitude: point.latitude, longitude: point.longitude });
    setQuery(initialLabel);
    setSearchError(null);
    setResolvingPin(true);

    void reverseGeocode(point, request.signal)
      .then((resolved) => {
        if (request.signal.aborted || !resolved) return;
        setDraft({ label: resolved, latitude: point.latitude, longitude: point.longitude });
        setQuery(resolved);
      })
      .catch(() => {
        // Оставляем координаты, если служба геокодирования недоступна
      })
      .finally(() => {
        if (!request.signal.aborted) setResolvingPin(false);
      });
  };

  const pickSample = (sample: Address) => {
    pendingReverse.current?.abort();
    setResolvingPin(false);
    setSearchError(null);
    setDraft(sample);
    setQuery(sample.label);

    // Если ограничений нет или район попадает в зелёную зону — можно подтвердить сразу.
    if (
      !restaurantId ||
      (!zonesQuery.loading && (!isRestricted || !!findMatchingZone(sample, zones)))
    ) {
      onChoose(sample);
    }
  };

  const pickZoneCenter = () => {
    const center = zoneCenter(zones);
    pickOnMap(center);
  };

  const search = async (event: React.FormEvent) => {
    event.preventDefault();
    if (query.trim().length < 3) {
      setSearchError("Введите адрес подробнее: улицу и номер дома");
      return;
    }

    pendingSearch.current?.abort();
    pendingReverse.current?.abort();
    const request = new AbortController();
    pendingSearch.current = request;
    setSearching(true);
    setResolvingPin(false);
    setSearchError(null);
    try {
      const found = await geocode(query, request.signal);
      if (request.signal.aborted) return;
      if (found) {
        setDraft(found);
        setQuery(found.label);
      } else {
        setSearchError("Такой адрес не найден. Попробуйте написать иначе или нажмите на карту");
      }
    } catch {
      if (!request.signal.aborted)
        setSearchError("Не удалось найти адрес — выберите точку прямо на карте");
    } finally {
      if (!request.signal.aborted) setSearching(false);
    }
  };

  const canConfirm = !!draft && !outsideZone && !noActiveZones;

  return (
    <dialog
      className="dialog address-sheet address-sheet--map"
      ref={dialog}
      aria-labelledby="address-title"
      onClose={onClose}
    >
      <div className="form">
        <div className="sheet-title">
          <FoodIcon name="pin" />
          <button
            type="button"
            className="secondary icon-button"
            aria-label="Закрыть"
            onClick={onClose}
          >
            <FoodIcon name="close" />
          </button>
        </div>

        <h2 id="address-title">Куда доставить?</h2>

        {restaurantId && (
          <p className="item__note address-zone-subtitle">
            {zonesQuery.loading
              ? `Загружаем зону доставки «${restaurantName}»…`
              : isCityWide
                ? `«${restaurantName}» доставляет везде — выберите любой адрес на карте или в поиске.`
                : isRestricted
                  ? `Зелёная зона — область доставки «${restaurantName}». Нажмите внутри зелёной области на карте.`
                  : noActiveZones
                    ? `У «${restaurantName}» сейчас нет активных зон доставки.`
                    : `Выберите адрес доставки для «${restaurantName}».`}
          </p>
        )}

        <form onSubmit={search} className="address-search-row">
          <input
            id="address"
            aria-label="Город, улица и дом"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Москва, Тверская улица, 7"
            autoComplete="street-address"
          />
          <button type="submit" className="secondary" disabled={searching}>
            {searching ? "Ищем…" : "Найти"}
          </button>
        </form>

        <Suspense
          fallback={
            <div className="address-map-placeholder" role="status">
              Загружаем карту…
            </div>
          }
        >
          <AddressPickerMap
            selected={draft}
            zones={zones}
            isRestricted={isRestricted}
            isInsideZone={isInsideZone}
            onPick={pickOnMap}
          />
        </Suspense>

        {resolvingPin && (
          <p className="item__note" role="status">
            Определяем адрес выбранной точки…
          </p>
        )}

        {searchError && (
          <p role="alert" className="notice notice--error">
            {searchError}
          </p>
        )}

        {zonesQuery.error && (
          <p role="alert" className="notice notice--quiet">
            Не удалось загрузить контур зоны доставки — вы всё равно можете выбрать точку на карте.
          </p>
        )}

        {restaurantId && matchingZone && draft && (
          <p className="notice notice--ok" role="status">
            {isCityWide
              ? `«${restaurantName}» доставляет по этому адресу · ${formatDelivery(matchingZone.deliveryFee)} · от ${formatMoney(matchingZone.minOrderAmount)}`
              : `Адрес в зелёной зоне «${matchingZone.name}» · ${formatDelivery(matchingZone.deliveryFee)} · от ${formatMoney(matchingZone.minOrderAmount)}`}
          </p>
        )}

        {outsideZone && (
          <div className="notice notice--error address-outside-alert" role="alert">
            <span>
              Эта точка вне зелёной зоны доставки «{restaurantName}». Выберите точку внутри зелёной
              области на карте.
            </span>
            <button type="button" className="secondary small" onClick={pickZoneCenter}>
              Выбрать в центре зоны
            </button>
          </div>
        )}

        {isRestricted && !draft && (
          <div className="address-zone-hint">
            <button type="button" className="secondary small" onClick={pickZoneCenter}>
              Поставить метку в центр зелёной зоны
            </button>
          </div>
        )}

        <div className="area-options" aria-label="Быстрый выбор района">
          {SAMPLE_ADDRESSES.map((sample) => {
            const sampleInZone =
              !isRestricted || zones.length === 0 || !!findMatchingZone(sample, zones);
            return (
              <button
                key={sample.label}
                disabled={searching}
                type="button"
                className={`secondary small${isRestricted && sampleInZone ? " area-option--in-zone" : ""}`}
                onClick={() => pickSample(sample)}
              >
                {sample.label}
              </button>
            );
          })}
        </div>

        <div className="address-actions">
          <button
            type="button"
            disabled={!canConfirm || searching}
            onClick={() => draft && onChoose(draft)}
          >
            Подтвердить адрес
          </button>

          {outsideZone && draft && (
            <button
              type="button"
              className="secondary"
              disabled={searching}
              onClick={() => onChoose(draft)}
            >
              Всё равно выбрать (для других ресторанов)
            </button>
          )}

          {address && (
            <button
              type="button"
              className="secondary"
              disabled={searching}
              onClick={() => onChoose(null)}
            >
              Показать все рестораны
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
