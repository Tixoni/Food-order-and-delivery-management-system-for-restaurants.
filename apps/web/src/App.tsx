import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { NavLink, Navigate, Route, Routes, matchPath, useLocation } from "react-router-dom";
import { useSession } from "./auth/session";
import { useBasket } from "./cart/basket";
import { ClientHeader } from "./components/ClientHeader";
import { FoodIcon } from "./components/FoodIcon";
import { AddressDialog, type AddressRestaurantContext } from "./components/AddressDialog";
import { BasketPage } from "./pages/BasketPage";
import { loadAddress, clearAddress, saveAddress, type Address } from "./pages/address";
import { StorefrontPage } from "./pages/StorefrontPage";
import { RestaurantMenuPage } from "./pages/RestaurantMenuPage";
import { LoginPage } from "./pages/LoginPage";
import { RegisterPage } from "./pages/RegisterPage";
import { CheckoutPage } from "./pages/CheckoutPage";
import { OrderPage } from "./pages/OrderPage";
import { OrdersPage } from "./pages/OrdersPage";

/*
 * Разделы сотрудников загружаются отдельно, по требованию: клиенту
 * на телефоне незачем скачивать библиотеку карт и редакторы панели
 * ресторана, чтобы выбрать пиццу.
 */
const MenuManagerPage = lazy(() =>
  import("./pages/manager/MenuManagerPage").then((m) => ({ default: m.MenuManagerPage })),
);
const ZoneEditorPage = lazy(() =>
  import("./pages/manager/ZoneEditorPage").then((m) => ({ default: m.ZoneEditorPage })),
);
const KitchenPage = lazy(() =>
  import("./pages/KitchenPage").then((m) => ({ default: m.KitchenPage })),
);
const CourierPage = lazy(() =>
  import("./pages/courier/CourierPage").then((m) => ({ default: m.CourierPage })),
);
const AdminRestaurantsPage = lazy(() =>
  import("./pages/manager/AdminRestaurantsPage").then((m) => ({
    default: m.AdminRestaurantsPage,
  })),
);

/**
 * Разделы приложения.
 *
 * Витрина открыта всем: выбирать еду клиент должен до того, как заводить
 * учётную запись. Разделы сотрудников закрыты — но закрыты они здесь
 * только для удобства: пункт меню, которого не видно, всё равно можно
 * открыть по прямой ссылке, поэтому каждое действие проверяется
 * на сервере (SEC-2).
 */

function RequireRole({ roles, children }: { roles: string[]; children: JSX.Element }) {
  const { user, loading, hasRole } = useSession();
  const location = useLocation();

  if (loading) {
    return (
      <main className="page">
        <p className="notice notice--quiet">Проверяем, кто вы…</p>
      </main>
    );
  }

  if (!user) {
    // После входа — обратно туда, куда шли: в оформление, а не на витрину.
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (!hasRole(...roles)) {
    return (
      <main className="page">
        <p className="notice notice--error">Этот раздел доступен другим сотрудникам.</p>
      </main>
    );
  }

  return (
    <Suspense
      fallback={
        <main className="page">
          <p className="notice notice--quiet">Загружаем раздел…</p>
        </main>
      }
    >
      {children}
    </Suspense>
  );
}

/**
 * Новая страница открывается сверху. Маршрутизатор сам прокрутку
 * не сбрасывает, и оформление заказа открывалось прокрученным туда,
 * где клиент нажал «Оформить» в меню.
 */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function profileLabel(name?: string, email?: string): string {
  const raw = name?.trim() || email?.trim() || "";
  if (!raw) return "Профиль";
  return raw.includes("@") ? raw.split("@")[0] : raw;
}

function staffSectionTitle(pathname: string): string {
  if (pathname.startsWith("/kitchen")) return "Кухня";
  if (pathname.startsWith("/courier")) return "Курьер";
  if (pathname.startsWith("/manage/menu")) return "Меню";
  if (pathname.startsWith("/manage/zone")) return "Зоны доставки";
  if (pathname.startsWith("/admin")) return "Администрирование";
  return "Панель";
}

function Header() {
  const { user, logout, hasRole } = useSession();
  const { pathname } = useLocation();
  const displayName = user ? profileLabel(user.name, user.email) : "";
  const initial = displayName ? displayName[0].toUpperCase() : "";

  return (
    <header className="mast">
      <div className="mast-inner">
        <div className="staff-brand">
          <NavLink className="wordmark" to="/" aria-label="Умами — главная">
            <i>
              <FoodIcon name="serve" size={28} />
            </i>
            умами<span>.</span>
          </NavLink>
          <span className="staff-workspace-badge">{staffSectionTitle(pathname)}</span>
        </div>

        <nav className="staff-nav" aria-label="Навигация сотрудника">
          <NavLink end to="/">
            <FoodIcon name="grid" size={16} />
            Витрина
          </NavLink>
          {hasRole("client") && (
            <NavLink to="/orders">
              <FoodIcon name="orders" size={16} />
              Заказы
            </NavLink>
          )}
          {hasRole("manager", "kitchen", "admin") && (
            <NavLink to="/kitchen">
              <FoodIcon name="utensils" size={16} />
              Кухня
            </NavLink>
          )}
          {hasRole("courier") && (
            <NavLink to="/courier">
              <FoodIcon name="pin" size={16} />
              Доставка
            </NavLink>
          )}
          {hasRole("manager", "kitchen", "admin") && (
            <NavLink to="/manage/menu">
              <FoodIcon name="orders" size={16} />
              Меню
            </NavLink>
          )}
          {hasRole("manager", "admin") && (
            <NavLink to="/manage/zone">
              <FoodIcon name="pin" size={16} />
              Зона доставки
            </NavLink>
          )}
          {hasRole("admin") && (
            <NavLink to="/admin/restaurants">
              <FoodIcon name="serve" size={16} />
              Рестораны
            </NavLink>
          )}
        </nav>

        {user ? (
          <div className="account-group">
            <span className="profile-chip" title={user.email ?? displayName}>
              <i className="profile-avatar" aria-hidden="true">
                {initial}
              </i>
              <span className="profile-name">{displayName}</span>
            </span>
            <button
              type="button"
              aria-label={`Выйти (${displayName})`}
              className="account account--logout"
              onClick={() => void logout()}
              title={`Выйти из аккаунта ${user.email ?? displayName}`}
            >
              <span>Выйти</span>
            </button>
          </div>
        ) : (
          <NavLink aria-label="Войти" className="account" to="/login">
            <FoodIcon name="user" size={17} />
            <span>Войти</span>
          </NavLink>
        )}
      </div>
    </header>
  );
}

export function App() {
  const { pathname } = useLocation();
  const basket = useBasket();
  const staff = /^\/(manage|kitchen|admin|courier)(\/|$)/.test(pathname);
  const [address, setAddress] = useState(loadAddress);
  const [editing, setEditing] = useState(false);
  const [addressContext, setAddressContext] = useState<AddressRestaurantContext | null>(null);

  const editAddress = (context?: AddressRestaurantContext) => {
    setAddressContext(context ?? null);
    setEditing(true);
  };

  const activeRestaurantContext = useMemo<AddressRestaurantContext | null>(() => {
    if (addressContext) return addressContext;
    const restaurantRoute = matchPath("/restaurants/:restaurantId", pathname);
    if (restaurantRoute?.params.restaurantId) {
      const id = restaurantRoute.params.restaurantId;
      return {
        id,
        name: basket.restaurantId === id ? basket.restaurantName : null,
      };
    }
    if ((pathname === "/basket" || pathname === "/checkout") && basket.restaurantId) {
      return { id: basket.restaurantId, name: basket.restaurantName };
    }
    return null;
  }, [addressContext, pathname, basket.restaurantId, basket.restaurantName]);

  const closeDialog = () => {
    setEditing(false);
    setAddressContext(null);
  };

  const choose = (next: Address | null) => {
    if (next) saveAddress(next);
    else clearAddress();
    setAddress(next);
    closeDialog();
  };
  return (
    <div className={staff ? "staff-shell" : "customer"}>
      <ScrollToTop />
      {staff ? (
        <Header />
      ) : (
        <ClientHeader address={address?.label} editAddress={() => editAddress()} />
      )}
      {editing && (
        <AddressDialog
          address={address}
          restaurant={activeRestaurantContext}
          onChoose={choose}
          onClose={closeDialog}
        />
      )}

      <Routes>
        <Route
          path="/"
          element={<StorefrontPage address={address} editAddress={() => editAddress()} />}
        />
        <Route
          path="/restaurants/:restaurantId"
          element={<RestaurantMenuPage address={address} editAddress={editAddress} />}
        />
        <Route
          path="/basket"
          element={
            <BasketPage
              address={address}
              editAddress={() =>
                editAddress(
                  basket.restaurantId
                    ? { id: basket.restaurantId, name: basket.restaurantName }
                    : undefined,
                )
              }
            />
          }
        />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />

        <Route
          path="/checkout"
          element={
            <RequireRole roles={["client"]}>
              <CheckoutPage
                address={address}
                editAddress={() =>
                  editAddress(
                    basket.restaurantId
                      ? { id: basket.restaurantId, name: basket.restaurantName }
                      : undefined,
                  )
                }
              />
            </RequireRole>
          }
        />
        <Route
          path="/orders"
          element={
            <RequireRole roles={["client"]}>
              <OrdersPage />
            </RequireRole>
          }
        />
        <Route
          path="/orders/:orderId"
          element={
            <RequireRole roles={["client"]}>
              <OrderPage />
            </RequireRole>
          }
        />

        <Route
          path="/kitchen"
          element={
            <RequireRole roles={["kitchen", "manager", "admin"]}>
              <KitchenPage />
            </RequireRole>
          }
        />
        <Route
          path="/courier"
          element={
            <RequireRole roles={["courier"]}>
              <CourierPage />
            </RequireRole>
          }
        />
        <Route
          path="/manage/menu"
          element={
            <RequireRole roles={["manager", "kitchen", "admin"]}>
              <MenuManagerPage />
            </RequireRole>
          }
        />
        <Route
          path="/manage/zone"
          element={
            <RequireRole roles={["manager", "admin"]}>
              <ZoneEditorPage />
            </RequireRole>
          }
        />
        <Route
          path="/admin/restaurants"
          element={
            <RequireRole roles={["admin"]}>
              <AdminRestaurantsPage />
            </RequireRole>
          }
        />

        <Route
          path="*"
          element={
            <main className="page">
              <p className="notice notice--quiet">Такой страницы нет.</p>
            </main>
          }
        />
      </Routes>
    </div>
  );
}
