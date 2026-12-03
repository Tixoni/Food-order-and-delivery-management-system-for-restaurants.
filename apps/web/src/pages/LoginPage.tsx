import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useSearchParams } from "react-router-dom";
import { call, useSession, type SessionUser } from "../auth/session";

/** Куда вести после входа: сотрудника — сразу в его раздел, клиента — на витрину. */
function homeOf(user: SessionUser): string {
  if (user.roles.includes("admin")) return "/admin/restaurants";
  if (user.roles.includes("courier")) return "/courier";
  if (user.roles.includes("kitchen")) return "/kitchen";
  if (user.roles.includes("manager")) return "/manage/menu";
  return "/";
}

/**
 * Вход в систему.
 *
 * Пароль уходит шлюзу, а от него — провайдеру входа (Keycloak); сама
 * система паролей не хранит (SEC-6). Если e-mail ещё не подтверждён,
 * здесь же можно запросить повторный 6-значный код и подтвердить почту.
 */
export function LoginPage() {
  const { user, login, error, errorReason } = useSession();
  const [params] = useSearchParams();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const [code, setCode] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifyInfo, setVerifyInfo] = useState<string | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  if (user) return <Navigate to={from ?? homeOf(user)} replace />;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setVerifyError(null);
    try {
      await login(username.trim(), password);
    } catch {
      // Текст ошибки показывает сеанс
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    if (resending || cooldown > 0) return;
    setResending(true);
    setVerifyError(null);
    setVerifyInfo(null);
    try {
      await call("/auth/verification/resend", { email: username.trim() });
      setVerifyInfo("Код отправлен повторно — проверьте почту.");
      setCooldown(60);
    } catch (failure) {
      setVerifyError(
        failure instanceof Error ? failure.message : "не удалось отправить код повторно",
      );
    } finally {
      setResending(false);
    }
  };

  const confirmAndLogin = async () => {
    const digits = code.replace(/\D/g, "");
    if (digits.length !== 6) {
      setVerifyError("Введите 6-значный код из письма");
      return;
    }
    setConfirming(true);
    setVerifyError(null);
    try {
      await call("/auth/verification/confirm", { email: username.trim(), code: digits });
      await login(username.trim(), password);
    } catch (failure) {
      setVerifyError(failure instanceof Error ? failure.message : "не удалось подтвердить код");
    } finally {
      setConfirming(false);
    }
  };

  return (
    <main className="page page--narrow account-page">
      <h1 className="page__title">Вход</h1>
      {params.get("verified") && (
        <p className="notice notice--ok" role="status">
          E-mail подтверждён — теперь можно войти.
        </p>
      )}
      <p className="page__hint">
        Для заказа и для работы сотрудников ресторана. Выбирать блюда можно и без входа.
      </p>

      <form className="card form" onSubmit={submit}>
        <div className="field">
          <label className="field__label" htmlFor="username">
            Логин или e-mail
          </label>
          <input
            id="username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            required
          />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="password">
            Пароль
          </label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            required
          />
        </div>
        {error && (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        )}
        {errorReason === "EMAIL_NOT_VERIFIED" && (
          <div className="verify-inline">
            <div className="field">
              <label className="field__label" htmlFor="login-verify-code">
                Код подтверждения из письма
              </label>
              <input
                id="login-verify-code"
                className="verify-code-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000"
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              />
            </div>
            {verifyInfo && (
              <p className="notice notice--ok" role="status">
                {verifyInfo}
              </p>
            )}
            {verifyError && (
              <p className="notice notice--error" role="alert">
                {verifyError}
              </p>
            )}
            <div className="verify-actions">
              <button
                type="button"
                disabled={confirming || code.length !== 6}
                onClick={() => void confirmAndLogin()}
              >
                {confirming ? "Проверяем…" : "Подтвердить код и войти"}
              </button>
              <button
                type="button"
                className="secondary"
                disabled={resending || cooldown > 0}
                onClick={() => void resend()}
              >
                {resending
                  ? "Отправляем…"
                  : cooldown > 0
                    ? `Повторно через ${cooldown} с`
                    : "Отправить код повторно"}
              </button>
            </div>
          </div>
        )}
        <button type="submit" disabled={busy || !username || !password}>
          {busy ? "Входим…" : "Войти"}
        </button>
      </form>

      <p className="page__hint">
        Впервые у нас? <Link to="/register">Зарегистрироваться</Link>
      </p>
    </main>
  );
}
