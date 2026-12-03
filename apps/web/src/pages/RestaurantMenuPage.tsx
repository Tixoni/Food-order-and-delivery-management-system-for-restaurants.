import { useMemo, useState } from "react";
import { useQuery } from "@apollo/client";
import { Link, useLocation, useParams } from "react-router-dom";
import { errorText } from "../api/client";
import {
  MENU,
  RESTAURANT,
  RESTAURANTS_NEARBY,
  type MenuItem,
  type MenuSection,
  type RestaurantSummary,
} from "../api/queries";
import { useBasket } from "../cart/basket";
import type { AddressRestaurantContext } from "../components/AddressDialog";
import { FoodIcon } from "../components/FoodIcon";
import { dishImageFor, restaurantMediaFor } from "../components/foodMedia";
import { BasketPanel } from "../components/BasketPanel";
import { ItemDialog } from "../components/ItemDialog";
import { formatDelivery, formatMinutes, formatMoney } from "../components/money";
import { minPrice } from "../components/modifiers";
import type { Address } from "./address";

/**
 * Меню ресторана для клиента (CAT-2, CAT-3).
 *
 * Клиенту приходит только то, что можно заказать: блюда из стоп-листа
 * каталог не отдаёт (CAT-4), и в меню они просто исчезают. Поэтому здесь
 * нет «серых» недоступных блюд — показывать то, что нельзя купить,
 * значит раздражать клиента.
 *
 * Условия доставки (стоимость, минимальная сумма) зависят от зоны,
 * в которую попал адрес, поэтому берутся из выдачи «рестораны по адресу».
 */

interface LocationState {
  cover?: string;
  fallbackCover?: string;
  restaurant?: RestaurantSummary;
}

const sectionArt: Record<string, string> = {
  Пицца: "pizza",
  "Суши и роллы": "nigiri",
  Бургеры: "burger",
};

function matches(item: MenuItem, filter: string): boolean {
  if (!filter) return true;
  const haystack = `${item.name} ${item.composition ?? ""} ${item.description ?? ""}`.toLowerCase();
  return filter
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

/** Сведения о ресторане: из перехода с витрины, иначе — из выдачи по адресу или из каталога. */
function useRestaurant(
  restaurantId: string,
  fromLink: RestaurantSummary | undefined,
  address: Address | null,
) {
  const nearby = useQuery<{ restaurantsNearby: RestaurantSummary[] }>(RESTAURANTS_NEARBY, {
    variables: { latitude: address?.latitude ?? 0, longitude: address?.longitude ?? 0 },
    skip: !address,
  });
  // Прямая ссылка без адреса или ресторан вне зоны адреса: условия зоны
  // неизвестны, но название и время готовки — из каталога.
  const single = useQuery<{ restaurant: RestaurantSummary | null }>(RESTAURANT, {
    variables: { id: restaurantId },
    skip:
      !!fromLink ||
      nearby.loading ||
      !!nearby.data?.restaurantsNearby.some((r) => r.id === restaurantId),
  });

  const restaurant =
    nearby.data?.restaurantsNearby.find((item) => item.id === restaurantId) ??
    (fromLink ? { ...fromLink, zone: undefined } : null) ??
    single.data?.restaurant ??
    null;

  return {
    restaurant,
    nearbyLoading: nearby.loading,
    nearbyError: nearby.error,
    nearbyLoaded: !!nearby.data,
  };
}

function Dish({
  item,
  categoryName,
  onChoose,
}: {
  item: MenuItem;
  categoryName: string;
  onChoose: () => void;
}) {
  const hasOptions = item.optionGroups.length > 0;
  const [imageMissing, setImageMissing] = useState(false);
  const src = dishImageFor(item, categoryName);

  return (
    <article className="item">
      {!imageMissing ? (
        <div className="dish-image-box">
          <img
            className="dish-image dish-image--white"
            src={src}
            alt={item.name}
            loading="lazy"
            onError={() => setImageMissing(true)}
          />
        </div>
      ) : (
        <div className="dish-symbol">
          <FoodIcon name="utensils" />
        </div>
      )}
      <div className="item__body">
        <div className="item__name">{item.name}</div>
        {(item.description || item.composition) && (
          <div className="item__note item__note--clamp">{item.description ?? item.composition}</div>
        )}
        <div className="item__note">
          {[
            item.weightGrams ? `${item.weightGrams} г` : null,
            item.calories ? `${item.calories} ккал` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </div>
      </div>
      <div className="item__aside">
        <span className="price">
          {hasOptions ? `от ${formatMoney(minPrice(item))}` : formatMoney(item.price)}
        </span>
        <button
          type="button"
          className="add-dish"
          aria-label={`${hasOptions ? "Выбрать" : "Добавить"} ${item.name}`}
          onClick={onChoose}
        >
          {hasOptions ? "Выбрать" : "+"}
        </button>
      </div>
    </article>
  );
}

export function RestaurantMenuPage({
  address,
  editAddress,
}: {
  address: Address | null;
  editAddress: (context?: AddressRestaurantContext) => void;
}) {
  const { restaurantId = "" } = useParams();
  const location = useLocation();
  const { restaurant, nearbyLoading, nearbyError, nearbyLoaded } = useRestaurant(
    restaurantId,
    (location.state as LocationState | null)?.restaurant,
    address,
  );
  const basket = useBasket();
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState<MenuItem | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  const menu = useQuery<{ menu: { categories: MenuSection[] } }>(MENU, {
    variables: { restaurantId, includeUnavailable: false },
  });

  const sections = useMemo(
    () =>
      (menu.data?.menu.categories ?? [])
        .map((section) => ({
          ...section,
          items: section.items.filter((item) => matches(item, filter)),
        }))
        .filter((section) => section.items.length > 0),
    [menu.data, filter],
  );

  const name = restaurant?.name ?? "Меню ресторана";
  const media = restaurantMediaFor(name);
  const routeState = location.state as LocationState | null;
  const primaryCover = routeState?.cover ?? media.primary;
  const fallbackCover = routeState?.fallbackCover ?? media.fallback;
  // Условия зоны известны, только если ресторан найден по адресу клиента.
  const terms = restaurant?.zone
    ? { deliveryFee: restaurant.deliveryFee, minOrderAmount: restaurant.minOrderAmount }
    : null;
  const outOfZone = !!address && nearbyLoaded && !nearbyLoading && !nearbyError && !terms;
  const openZonePicker = () => editAddress({ id: restaurantId, name });

  const addToBasket = (
    item: MenuItem,
    line: {
      quantity: number;
      selections: Array<{ groupId: string; optionIds: string[] }>;
      optionNames: string[];
      unitPrice: number;
    },
  ) => {
    const target = { id: restaurantId, name };
    const entry = { itemId: item.id, name: item.name, ...line };
    if (!basket.add(target, entry)) {
      const replace = window.confirm(
        `В корзине блюда из «${basket.restaurantName}». Привезти заказ из двух ресторанов одним курьером нельзя. Начать новую корзину?`,
      );
      if (!replace) return;
      basket.add(target, entry, true);
    }
    setOpen(null);
    setAdded(item.name);
    window.setTimeout(() => setAdded(null), 2500);
  };

  const choose = (item: MenuItem) => {
    if (item.optionGroups.length === 0) {
      addToBasket(item, { quantity: 1, selections: [], optionNames: [], unitPrice: item.price });
    } else {
      setOpen(item);
    }
  };

  return (
    <main className="page page--wide">
      <p className="page__crumbs">
        <Link to="/">← Все рестораны</Link>
      </p>
      <header
        className="menu-cover"
        style={{
          backgroundImage: `linear-gradient(90deg, #15100ef5, #15100e70), url("${primaryCover}"), url("${fallbackCover}")`,
        }}
      >
        <span className="hero-location">
          <FoodIcon name="serve" size={17} />
          Меню ресторана
        </span>
        <h1 className="page__title">{name}</h1>
        {restaurant && (
          <p className="restaurant__meta restaurant__meta--header">
            {terms ? (
              <>
                <span>{formatDelivery(terms.deliveryFee)}</span>
                <span>заказ от {formatMoney(terms.minOrderAmount)}</span>
                {restaurant.zone?.name === "Доставка везде" && (
                  <span className="venue-badge venue-badge--everywhere">Доставка везде</span>
                )}
              </>
            ) : (
              <span>Условия доставки зависят от адреса</span>
            )}
            <span>готовят ~{formatMinutes(restaurant.avgCookingTimeMin)}</span>
          </p>
        )}
      </header>
      {outOfZone && (
        <div className="notice notice--error menu-zone-banner" role="alert">
          <span>
            «{name}» не доставляет по адресу «{address.label}». Выберите адрес внутри зелёной зоны
            доставки.
          </span>
          <button type="button" className="secondary small" onClick={openZonePicker}>
            Показать зелёную зону
          </button>
        </div>
      )}
      {!address && (
        <div className="notice notice--quiet menu-zone-banner">
          <span>Проверьте, входит ли ваш адрес в зону доставки «{name}».</span>
          <button type="button" className="secondary small" onClick={openZonePicker}>
            Выбрать адрес на карте
          </button>
        </div>
      )}
      <div className="menu-layout">
        <div className="menu-layout__main">
          {menu.loading && !menu.data && <p className="notice notice--quiet">Загружаем меню…</p>}
          {menu.error && <p className="notice notice--error">{errorText(menu.error)}</p>}

          {menu.data && (
            <>
              <div className="menu-tools">
                <input
                  type="search"
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                  placeholder="Найти блюдо: «сыр», «острый»…"
                  aria-label="Поиск по меню"
                />
                <nav className="chips" aria-label="Разделы меню">
                  {sections.map((section) => (
                    <a key={section.id} className="chip" href={`#section-${section.id}`}>
                      {section.name}
                    </a>
                  ))}
                </nav>
              </div>

              {sections.length === 0 && (
                <p className="notice notice--quiet">
                  {filter
                    ? "Ничего не нашлось — попробуйте другое слово."
                    : "В меню пока ничего нет."}
                </p>
              )}

              {sections.map((section) => (
                <section key={section.id} id={`section-${section.id}`} className="menu-section">
                  <h2
                    className={
                      sectionArt[section.name] ? "section__title section-photo" : "section__title"
                    }
                    style={
                      sectionArt[section.name]
                        ? {
                            backgroundImage: `linear-gradient(90deg,#1a100ee8,transparent), url("/food/${sectionArt[section.name]}.webp")`,
                          }
                        : undefined
                    }
                  >
                    {section.name}
                  </h2>
                  <div className="dish-grid">
                    {section.items.map((item) => (
                      <Dish
                        key={item.id}
                        item={item}
                        categoryName={section.name}
                        onChoose={() => choose(item)}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </>
          )}
        </div>

        <div className="menu-layout__side" id="basket">
          <BasketPanel
            terms={basket.restaurantId === restaurantId || basket.lines.length === 0 ? terms : null}
            outOfZone={
              (basket.restaurantId === restaurantId || basket.lines.length === 0) && outOfZone
            }
            onEditAddress={
              basket.restaurantId && basket.restaurantId !== restaurantId
                ? () =>
                    editAddress({
                      id: basket.restaurantId!,
                      name: basket.restaurantName,
                    })
                : openZonePicker
            }
          />
        </div>
      </div>

      {basket.count > 0 && (
        <a className="basket-bar" href="#basket">
          <span>Корзина · {basket.count}</span>
          <span className="price">{formatMoney(basket.itemsAmount)}</span>
        </a>
      )}

      {added && (
        <p className="toast" role="status">
          «{added}» в корзине
        </p>
      )}

      {open && (
        <ItemDialog
          item={open}
          onAdd={(line) => addToBasket(open, line)}
          onClose={() => setOpen(null)}
        />
      )}
    </main>
  );
}
