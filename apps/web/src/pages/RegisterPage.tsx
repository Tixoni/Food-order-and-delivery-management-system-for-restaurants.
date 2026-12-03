import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { call, useSession } from "../auth/session";

const INITIAL_RESEND_WAIT = 30;
const REPEAT_RESEND_WAIT = 60;

/**
 * Регистрация клиента с подтверждением e-mail по 6-значному коду (AUTH-1).
 *
 * После отправки формы клиент вводит 6-значный код из письма прямо на этой
 * странице и сразу входит в систему. Если письмо не пришло, здесь же есть
 * кнопка повторной отправки с таймером.
 */
export function RegisterPage() {
  const { user, login } = useSession();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const [code, setCode] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  if (user) return <Navigate to="/" replace />;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const result = await call<{ email: string }>("/auth/register", {
        email: email.trim(),
        name: name.trim() || undefined,
        password,
      });
      setSentTo(result.email);
      setCode("");
      setCooldown(INITIAL_RESEND_WAIT);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "не удалось зарегистрироваться");
    } finally {
      setBusy(false);
    }
  };

  const confirmCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!sentTo) return;
    const digits = code.replace(/\D/g, "");
    if (digits.length !== 6) {
      setError("Введите 6-значный код из письма");
      return;
    }

    setConfirming(true);
    setError(null);
    setInfo(null);
    try {
      await call("/auth/verification/confirm", { email: sentTo, code: digits });
      try {
        await login(sentTo, password);
        navigate("/", { replace: true });
      } catch {
        navigate("/login?verified=1", { replace: true });
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "не удалось подтвердить код");
    } finally {
      setConfirming(false);
    }
  };

  const resend = async () => {
    if (!sentTo || resending || cooldown > 0) return;
    setResending(true);
    setError(null);
    setInfo(null);
    try {
      await call("/auth/verification/resend", { email: sentTo });
      setInfo(`Новый код отправлен на ${sentTo}`);
      setCooldown(REPEAT_RESEND_WAIT);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "не удалось отправить код повторно");
    } finally {
      setResending(false);
    }
  };

  if (sentTo) {
    return (
      <main className="page page--narrow account-page">
        <h1 className="page__title">Подтвердите почту</h1>
        <form className="card form" onSubmit={confirmCode}>
          <p>
            Мы отправили 6-значный код на <strong>{sentTo}</strong>. Введите его ниже — после этого
            вы сразу войдёте в аккаунт.
          </p>

          <div className="field">
            <label className="field__label" htmlFor="verify-code">
              Код из письма
            </label>
            <input
              id="verify-code"
              className="verify-code-input"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="000000"
              maxLength={6}
              autoFocus
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              required
            />
          </div>

          {info && (
            <p className="notice notice--ok" role="status">
              {info}
            </p>
          )}
          {error && (
            <p className="notice notice--error" role="alert">
              {error}
            </p>
          )}

          <button type="submit" disabled={confirming || code.length !== 6}>
            {confirming ? "Проверяем код…" : "Подтвердить почту"}
          </button>

          <div className="verify-actions">
            <button
              type="button"
              className="secondary"
              disabled={resending || cooldown > 0}
              onClick={() => void resend()}
            >
              {resending
                ? "Отправляем…"
                : cooldown > 0
                  ? `Отправить код повторно через ${cooldown} с`
                  : "Отправить код повторно"}
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setSentTo(null);
                setError(null);
                setInfo(null);
                setCode("");
              }}
            >
              Указать другой e-mail
            </button>
          </div>

          <p className="item__note">
            Письма нет? Проверьте папку «Спам» или запросите код повторно.
          </p>
        </form>

        <p className="page__hint">
          Уже подтвердили? <Link to="/login">Перейти ко входу</Link>
        </p>
      </main>
    );
  }

  return (
    <main className="page page--narrow account-page">
      <h1 className="page__title">Регистрация</h1>
      <p className="page__hint">Нужна, чтобы оформлять заказы и следить за доставкой.</p>

      <form className="card form" onSubmit={submit}>
        <div className="field">
          <label className="field__label" htmlFor="email">
            E-mail
          </label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            required
          />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="name">
            Как к вам обращаться
          </label>
          <input
            id="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="given-name"
            maxLength={100}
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
            autoComplete="new-password"
            minLength={8}
            required
          />
          <span className="item__note">Не меньше 8 символов и не совпадает с e-mail</span>
        </div>
        {error && (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy || !email || password.length < 8}>
          {busy ? "Отправляем…" : "Зарегистрироваться"}
        </button>
      </form>

      <p className="page__hint">
        Уже есть учётная запись? <Link to="/login">Войти</Link>
      </p>
    </main>
  );
}
