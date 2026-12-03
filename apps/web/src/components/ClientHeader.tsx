import { NavLink } from "react-router-dom";
import { useSession } from "../auth/session";
import { useBasket } from "../cart/basket";
import { FoodIcon } from "./FoodIcon";

function profileLabel(name?: string, email?: string): string {
  const raw = name?.trim() || email?.trim() || "";
  if (!raw) return "Профиль";
  return raw.includes("@") ? raw.split("@")[0] : raw;
}

export function ClientHeader({
  address,
  editAddress,
}: {
  address?: string;
  editAddress: () => void;
}) {
  const { user, hasRole, logout } = useSession();
  const { count } = useBasket();
  const staff = hasRole("manager", "admin", "courier", "kitchen");
  const displayName = user ? profileLabel(user.name, user.email) : "";
  const initial = displayName ? displayName[0].toUpperCase() : "";
  return (
    <header className="mast">
      <div className="mast-inner">
        <NavLink className="wordmark" to="/" aria-label="Умами — главная">
          <i>
            <FoodIcon name="serve" size={28} />
          </i>
          умами<span>.</span>
        </NavLink>
        <button type="button" className="delivery-pin" onClick={editAddress}>
          <FoodIcon name="pin" size={18} />
          <span>{address || "Адрес доставки"}</span>
          <FoodIcon name="down" size={14} />
        </button>
        <nav className="shop-nav" aria-label="Навигация покупателя">
          <NavLink end to="/">
            <FoodIcon name="grid" size={17} />
            Каталог
          </NavLink>
          {(!user || hasRole("client")) && (
            <NavLink to="/orders">
              <FoodIcon name="orders" size={17} />
              Заказы
            </NavLink>
          )}
          <NavLink to="/basket">
            <FoodIcon name="bag" size={17} />
            Корзина{count > 0 && <b>{count}</b>}
          </NavLink>
        </nav>
        {staff && (
          <details className="staff-links">
            <summary>Для сотрудников</summary>
            <div>
              {hasRole("manager", "kitchen", "admin") && (
                <>
                  <NavLink to="/kitchen">Кухня</NavLink>
                  <NavLink to="/manage/menu">Меню</NavLink>
                </>
              )}
              {hasRole("manager", "admin") && <NavLink to="/manage/zone">Зона доставки</NavLink>}
              {hasRole("admin") && <NavLink to="/admin/restaurants">Рестораны</NavLink>}
              {hasRole("courier") && <NavLink to="/courier">Доставка</NavLink>}
            </div>
          </details>
        )}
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
