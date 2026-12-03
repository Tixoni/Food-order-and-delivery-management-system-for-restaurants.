import type { MenuSection } from "../../domain/menu-category";

/**
 * Кэш собранного меню.
 */
export interface MenuCache {
  /** Готовое меню или null, если в кэше его нет. */
  read(restaurantId: string, includeUnavailable: boolean): Promise<MenuSection[] | null>;

  write(restaurantId: string, includeUnavailable: boolean, sections: MenuSection[]): Promise<void>;

  /** Сбрасывает оба варианта меню ресторана — и клиентский, и для менеджера. */
  invalidate(restaurantId: string): Promise<void>;
}

export const MENU_CACHE = Symbol("MenuCache");
