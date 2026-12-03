import { useEffect, useState } from "react";
import { useQuery } from "@apollo/client";
import { Link } from "react-router-dom";
import { RESTAURANTS, RESTAURANTS_NEARBY, type RestaurantSummary } from "../api/queries";
import { formatDelivery, formatMoney } from "../components/money";
import { FoodIcon } from "../components/FoodIcon";
import { restaurantMediaFor } from "../components/foodMedia";
import type { Address } from "./address";

export function StorefrontPage({
  address,
  editAddress,
}: {
  address: Address | null;
  editAddress: () => void;
}) {
  const [limit, setLimit] = useState(12);
  const [pageError, setPageError] = useState(false);
  const [fast, setFast] = useState(false);
  const [free, setFree] = useState(false);
  const [name, setName] = useState("");
  const nearby = useQuery<{ restaurantsNearby: RestaurantSummary[] }>(RESTAURANTS_NEARBY, {
    variables: { latitude: address?.latitude ?? 0, longitude: address?.longitude ?? 0 },
    skip: !address,
  });

  // Пока адрес не указан, показывается общий список: пустой экран
  // с одним полем ввода не объясняет, что вообще есть в системе.
  const all = useQuery<{
    restaurants: { items: RestaurantSummary[]; total: number; page: number; pageSize: number };
  }>(RESTAURANTS, { variables: { page: 1, pageSize: 50 }, skip: !!address });

  const restaurants = address ? nearby.data?.restaurantsNearby : all.data?.restaurants.items;
  const loading = address ? nearby.loading : all.loading;
  const failure = address ? nearby.error : all.error;

  const entries = (restaurants ?? []).map((r) => ({
    r,
    media: restaurantMediaFor(r.name),
  }));
  const visible = entries.filter(
    ({ r }) =>
      r.name.toLocaleLowerCase().includes(name.trim().toLocaleLowerCase()) &&
      (!fast || r.avgCookingTimeMin <= 30) &&
      (!address || !free || r.deliveryFee === 0),
  );
  const catalogPage = all.data?.restaurants;
  const hasMore =
    !address && !!catalogPage && catalogPage.page * catalogPage.pageSize < catalogPage.total;
  const needsMore = hasMore && (visible.length < limit || !!name.trim() || fast);
  const { fetchMore } = all;
  useEffect(() => {
    if (!needsMore || pageError || !catalogPage) return;
    let active = true;
    void fetchMore({
      variables: { page: catalogPage.page + 1 },
      updateQuery: (previous, { fetchMoreResult }) => {
        const next = fetchMoreResult?.restaurants;
        if (!next || next.page !== previous.restaurants.page + 1) return previous;
        return { restaurants: { ...next, items: [...previous.restaurants.items, ...next.items] } };
      },
    }).catch(() => {
      if (active) setPageError(true);
    });
    return () => {
      active = false;
    };
  }, [needsMore, pageError, catalogPage, fetchMore]);
  return (
    <main className="page discover">
      <section className="food-hero">
        <div className="hero-content">
          <span className="hero-location">
            <FoodIcon name="pin" size={15} /> Доставка еды · Москва
          </span>
          <h1>
            Что сегодня
            <br />
            <em>на ужин?</em>
          </h1>
          <a className="hero-action" href="#catalog">
            Выбрать ресторан <FoodIcon name="arrow" size={17} />
          </a>
        </div>
      </section>
      <section id="catalog" className="catalog">
        <div className="catalog-heading">
          <h2>
            {address ? "Рестораны рядом" : "Рестораны"}{" "}
            {restaurants && (
              <small>
                {hasMore && !fast && !name.trim() ? catalogPage?.total : visible.length}
              </small>
            )}
          </h2>
          <label className="catalog-search">
            <FoodIcon name="search" size={18} />
            <input
              type="search"
              aria-label="Поиск по названию ресторана"
              placeholder="Найти ресторан"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        </div>
        <div className="catalog-filters">
          <button
            className="filter"
            aria-pressed={!fast && (!address || !free)}
            onClick={() => {
              setFast(false);
              setFree(false);
            }}
          >
            <FoodIcon name="grid" size={15} />
            Все
          </button>
          <button className="filter" aria-pressed={fast} onClick={() => setFast(!fast)}>
            <FoodIcon name="clock" size={16} />
            Готовят до 30 мин
          </button>
          {address && (
            <button className="filter" aria-pressed={free} onClick={() => setFree(!free)}>
              Бесплатная доставка
            </button>
          )}
        </div>
        {loading && (
          <p className="notice notice--quiet" role="status">
            Загружаем рестораны…
          </p>
        )}
        {failure && (
          <div className="empty-panel" role="alert">
            <FoodIcon name="serve" size={36} />
            <h3>Каталог временно недоступен</h3>
            <button
              className="secondary"
              onClick={() => void (address ? nearby : all).refetch().catch(() => undefined)}
            >
              Попробовать снова
            </button>
          </div>
        )}
        {!loading && !failure && visible.length === 0 && !needsMore && (
          <div className="empty-panel">
            <FoodIcon name="search" size={32} />
            <h3>Рестораны не найдены</h3>
            {restaurants?.length ? (
              <button
                className="secondary"
                onClick={() => {
                  setName("");
                  setFast(false);
                  setFree(false);
                }}
              >
                Сбросить фильтры
              </button>
            ) : (
              <button className="secondary" onClick={editAddress}>
                Выбрать другой адрес
              </button>
            )}
          </div>
        )}
        <div className="venue-grid">
          {visible.slice(0, limit).map(({ r, media }) => (
            <Link
              key={r.id}
              className="venue"
              to={`/restaurants/${r.id}`}
              state={{ restaurant: r, cover: media.primary, fallbackCover: media.fallback }}
            >
              <div className="venue-picture">
                <img
                  src={media.primary}
                  alt=""
                  loading="lazy"
                  onError={(event) => {
                    const img = event.currentTarget;
                    if (!img.dataset.fallbackApplied) {
                      img.dataset.fallbackApplied = "1";
                      img.src = media.fallback;
                    }
                  }}
                />
                <span>
                  <FoodIcon name="clock" size={14} />
                  Готовят · {r.avgCookingTimeMin} мин
                </span>
              </div>
              <div className="venue-caption">
                <div>
                  <h3>{r.name}</h3>
                  <p>
                    {formatDelivery(r.deliveryFee)} · от {formatMoney(r.minOrderAmount)}
                    {r.zone?.name === "Доставка везде" && (
                      <span className="venue-badge venue-badge--everywhere">Доставка везде</span>
                    )}
                  </p>
                </div>
                <i>
                  <FoodIcon name="arrow" size={16} />
                </i>
              </div>
            </Link>
          ))}
        </div>
        {needsMore && !pageError && (
          <p className="item__note" role="status">
            Загружаем рестораны…
          </p>
        )}
        {hasMore && pageError && (
          <button className="secondary catalog-more" onClick={() => setPageError(false)}>
            Повторить загрузку ресторанов
          </button>
        )}
        {(visible.length > limit || (hasMore && !needsMore)) && (
          <button
            className="secondary catalog-more"
            onClick={() => setLimit((value) => value + 12)}
          >
            Показать ещё
          </button>
        )}
      </section>
    </main>
  );
}
