import { useQuery } from "@apollo/client";
import { Link } from "react-router-dom";
import { RESTAURANTS_NEARBY, type RestaurantSummary } from "../api/queries";
import { useBasket } from "../cart/basket";
import { BasketPanel } from "../components/BasketPanel";
import type { Address } from "./address";

export function BasketPage({
  address,
  editAddress,
}: {
  address: Address | null;
  editAddress: () => void;
}) {
  const basket = useBasket();
  const nearby = useQuery<{ restaurantsNearby: RestaurantSummary[] }>(RESTAURANTS_NEARBY, {
    variables: { latitude: address?.latitude ?? 0, longitude: address?.longitude ?? 0 },
    skip: !address || !basket.count,
  });
  const offer = nearby.data?.restaurantsNearby.find((r) => r.id === basket.restaurantId);
  return (
    <main className="page page--narrow bag-page">
      <h1 className="page__title">Корзина</h1>
      <BasketPanel
        terms={offer ?? null}
        outOfZone={!!address && !nearby.loading && !nearby.error && !offer}
        onEditAddress={editAddress}
      />
      {basket.count > 0 && address && !offer && (nearby.loading || nearby.error) && (
        <p role="status" className="notice notice--quiet">
          {nearby.loading ? "Проверяем адрес…" : "Не удалось получить условия доставки."}
        </p>
      )}
      <Link
        className="button secondary-link"
        to={basket.restaurantId ? `/restaurants/${basket.restaurantId}` : "/"}
      >
        {basket.count ? "Вернуться в меню" : "Перейти в каталог"}
      </Link>
    </main>
  );
}
