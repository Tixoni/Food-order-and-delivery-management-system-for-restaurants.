/**
 * Адрес доставки клиента — общий для витрины и меню.
 *
 * Запоминается в браузере между заходами: спрашивать его каждый раз —
 * значит заставлять клиента делать лишнюю работу. Это не персональные
 * данные в смысле учётной записи: адрес остаётся на устройстве клиента
 * и уходит на сервер только координатами при поиске ресторанов.
 */
export interface Address {
  label: string;
  latitude: number;
  longitude: number;
}

const STORAGE_KEY = "fd:address";

export function loadAddress(): Address | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    const address = saved ? JSON.parse(saved) : null;
    if (
      !address ||
      typeof address.label !== "string" ||
      !address.label.trim() ||
      !Number.isFinite(address.latitude) ||
      Math.abs(address.latitude) > 90 ||
      !Number.isFinite(address.longitude) ||
      Math.abs(address.longitude) > 180
    )
      return null;
    return address;
  } catch {
    // Запрет на хранение в браузере не должен ломать витрину
    return null;
  }
}

export function saveAddress(address: Address): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(address));
  } catch {
    // см. loadAddress
  }
}

export function clearAddress(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // см. loadAddress
  }
}
