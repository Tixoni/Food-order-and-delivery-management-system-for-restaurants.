/**
 * Синхронизация настроек области Keycloak (клиенты регистрации и SMTP).
 *
 * Keycloak импортирует realm-food-delivery.json только при первом запуске
 * пустого тома. Этот сценарий приводит уже работающий Keycloak к актуальному
 * состоянию без сброса базы:
 *   1. Гарантирует наличие служебного клиента gateway-admin с ролями manage-users / view-users.
 *   2. Проверяет redirectUris / webOrigins клиента web (включая http://localhost:13080/*).
 *   3. Настраивает SMTP-сервер области:
 *      - если в .env заданы SMTP_HOST, SMTP_USER и SMTP_PASSWORD — включает реальную
 *        отправку писем подтверждения (Mail.ru, Яндекс, Gmail и др.);
 *      - иначе использует локальный Mailpit (mailpit:1025).
 *
 * Запуск отдельно: npm run auth:sync
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");

function loadDotEnv() {
  const envPath = path.join(ROOT, ".env");
  if (!existsSync(envPath)) return {};
  const parsed = {};
  for (const rawLine of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    parsed[key] = value;
  }
  return parsed;
}

const env = { ...loadDotEnv(), ...process.env };

const KEYCLOAK = env.KEYCLOAK_URL ?? `http://localhost:${env.KEYCLOAK_PORT ?? "18080"}`;
const REALM = env.KEYCLOAK_REALM ?? "food-delivery";
const ADMIN = env.KEYCLOAK_ADMIN ?? "admin";
const ADMIN_PASSWORD = env.KEYCLOAK_ADMIN_PASSWORD ?? "admin";
const ADMIN_CLIENT_ID = env.AUTH_ADMIN_CLIENT_ID ?? "gateway-admin";
const ADMIN_CLIENT_SECRET = env.AUTH_ADMIN_CLIENT_SECRET ?? "gateway-admin-dev-secret";
const WEB_PORT = env.WEB_PORT ?? "13080";
const MAILPIT_UI_PORT = env.MAILPIT_UI_PORT ?? "18025";

async function adminToken() {
  const response = await fetch(`${KEYCLOAK}/realms/master/protocol/openid-connect/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "password",
      client_id: "admin-cli",
      username: ADMIN,
      password: ADMIN_PASSWORD,
    }),
  });
  if (!response.ok) {
    throw new Error(`не удалось войти в Keycloak как администратор (${response.status})`);
  }
  return (await response.json()).access_token;
}

async function kc(token, apiPath, options = {}) {
  const response = await fetch(`${KEYCLOAK}/admin/realms/${REALM}${apiPath}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  return response;
}

async function ensureWebClient(token) {
  const listRes = await kc(token, `/clients?clientId=web`);
  if (!listRes.ok) throw new Error(`не удалось получить клиента web (${listRes.status})`);
  const [web] = await listRes.json();
  if (!web) throw new Error("в области Keycloak отсутствует клиент web");

  const requiredRedirects = [
    "http://localhost:5173/*",
    `http://localhost:${WEB_PORT}/*`,
    `http://127.0.0.1:${WEB_PORT}/*`,
    `http://127.0.0.2:${WEB_PORT}/*`,
    "http://localhost:3000/*",
  ];
  const requiredOrigins = [
    "http://localhost:5173",
    `http://localhost:${WEB_PORT}`,
    `http://127.0.0.1:${WEB_PORT}`,
    `http://127.0.0.2:${WEB_PORT}`,
    "http://localhost:3000",
  ];

  const redirectUris = [...new Set([...(web.redirectUris ?? []), ...requiredRedirects])];
  const webOrigins = [...new Set([...(web.webOrigins ?? []), ...requiredOrigins])];

  const updateRes = await kc(token, `/clients/${web.id}`, {
    method: "PUT",
    body: { ...web, redirectUris, webOrigins },
  });
  if (!updateRes.ok) {
    throw new Error(`не удалось обновить redirectUris клиента web (${updateRes.status})`);
  }
}

async function ensureGatewayAdminClient(token) {
  const listRes = await kc(token, `/clients?clientId=${encodeURIComponent(ADMIN_CLIENT_ID)}`);
  if (!listRes.ok) {
    throw new Error(`не удалось проверить клиента ${ADMIN_CLIENT_ID} (${listRes.status})`);
  }
  let [client] = await listRes.json();

  const desiredClient = {
    clientId: ADMIN_CLIENT_ID,
    name: "Шлюз: регистрация клиентов",
    enabled: true,
    protocol: "openid-connect",
    publicClient: false,
    clientAuthenticatorType: "client-secret",
    secret: ADMIN_CLIENT_SECRET,
    standardFlowEnabled: false,
    directAccessGrantsEnabled: false,
    implicitFlowEnabled: false,
    serviceAccountsEnabled: true,
  };

  if (!client) {
    const createRes = await kc(token, `/clients`, { method: "POST", body: desiredClient });
    if (!createRes.ok) {
      throw new Error(`не удалось создать клиента ${ADMIN_CLIENT_ID} (${createRes.status})`);
    }
    const reload = await kc(token, `/clients?clientId=${encodeURIComponent(ADMIN_CLIENT_ID)}`);
    [client] = await reload.json();
    console.log(`  создан служебный клиент ${ADMIN_CLIENT_ID}`);
  } else {
    const updateRes = await kc(token, `/clients/${client.id}`, {
      method: "PUT",
      body: { ...client, ...desiredClient },
    });
    if (!updateRes.ok) {
      throw new Error(`не удалось обновить клиента ${ADMIN_CLIENT_ID} (${updateRes.status})`);
    }
  }

  // Назначаем служебной учётной записи роли manage-users и view-users из realm-management
  const saRes = await kc(token, `/clients/${client.id}/service-account-user`);
  if (!saRes.ok) {
    throw new Error(`не удалось получить service-account-user (${saRes.status})`);
  }
  const saUser = await saRes.json();

  const rmListRes = await kc(token, `/clients?clientId=realm-management`);
  const [realmMgmt] = await rmListRes.json();
  if (!realmMgmt) throw new Error("не найден системный клиент realm-management");

  const rolesRes = await kc(token, `/clients/${realmMgmt.id}/roles`);
  const allRoles = await rolesRes.json();
  const needed = allRoles.filter((r) => r.name === "manage-users" || r.name === "view-users");

  const assignRes = await kc(token, `/users/${saUser.id}/role-mappings/clients/${realmMgmt.id}`, {
    method: "POST",
    body: needed,
  });
  if (!assignRes.ok) {
    throw new Error(`не удалось выдать права ${ADMIN_CLIENT_ID} (${assignRes.status})`);
  }
}

function buildSmtpConfig() {
  const host = env.SMTP_HOST?.trim();
  const user = env.SMTP_USER?.trim();
  const password = env.SMTP_PASSWORD?.trim();

  if (!host) {
    return {
      mode: "mailpit",
      smtpServer: {
        host: "mailpit",
        port: "1025",
        from: "noreply@food.local",
        fromDisplayName: "Доставка еды",
        auth: "false",
        ssl: "false",
        starttls: "false",
      },
    };
  }

  const defaultPort = host.includes("mail.ru") || host.includes("yandex") ? "465" : "587";
  const port = String(env.SMTP_PORT?.trim() || defaultPort);
  const ssl = env.SMTP_SSL?.trim() ? env.SMTP_SSL.trim().toLowerCase() === "true" : port === "465";
  const starttls = env.SMTP_STARTTLS?.trim()
    ? env.SMTP_STARTTLS.trim().toLowerCase() === "true"
    : !ssl && port === "587";
  const auth = Boolean(user && password);
  const from = env.SMTP_FROM?.trim() || user || "noreply@food.local";
  const fromDisplayName = env.SMTP_FROM_NAME?.trim() || "Доставка еды";

  return {
    mode: "real",
    smtpServer: {
      host,
      port,
      from,
      fromDisplayName,
      auth: auth ? "true" : "false",
      ssl: ssl ? "true" : "false",
      starttls: starttls ? "true" : "false",
      ...(auth ? { user, password } : {}),
    },
  };
}

async function syncRealmSmtp(token) {
  const realmRes = await kc(token, ``);
  if (!realmRes.ok) throw new Error(`не удалось прочитать область ${REALM} (${realmRes.status})`);
  const realm = await realmRes.json();

  const { mode, smtpServer } = buildSmtpConfig();
  const updateRes = await kc(token, ``, {
    method: "PUT",
    body: {
      ...realm,
      registrationAllowed: true,
      loginWithEmailAllowed: true,
      verifyEmail: true,
      smtpServer,
    },
  });
  if (!updateRes.ok) {
    throw new Error(`не удалось обновить настройки SMTP в Keycloak (${updateRes.status})`);
  }

  if (mode === "real") {
    console.log(
      `  SMTP: реальная отправка через ${smtpServer.host}:${smtpServer.port} (от ${smtpServer.from})`,
    );
  } else {
    console.log(
      `  SMTP: локальный Mailpit (http://localhost:${MAILPIT_UI_PORT}). Для реальных писем задайте SMTP_* в .env`,
    );
  }
}

async function ensureUserProfile(token) {
  const res = await kc(token, `/users/profile`);
  if (!res.ok) return;
  const profile = await res.json();
  if (!Array.isArray(profile.attributes)) return;

  // В форме регистрации фамилия и имя необязательны — иначе Keycloak
  // отклоняет вход с «Account is not fully set up».
  const attributes = profile.attributes.map((attr) => {
    if (attr.name === "firstName" || attr.name === "lastName") {
      const next = { ...attr };
      delete next.required;
      return next;
    }
    return attr;
  });

  const putRes = await kc(token, `/users/profile`, {
    method: "PUT",
    body: { ...profile, attributes },
  });
  if (!putRes.ok) {
    throw new Error(`не удалось обновить профиль пользователей Keycloak (${putRes.status})`);
  }
}

async function ensureDefaultClientRole(token) {
  const clientRoleRes = await kc(token, `/roles/client`);
  if (!clientRoleRes.ok) return;
  const clientRole = await clientRoleRes.json();

  // Добавляем роль client в состав default-roles-food-delivery, чтобы
  // каждый новый зарегистрированный пользователь сразу мог оформлять заказы.
  const addRes = await kc(token, `/roles/default-roles-${REALM}/composites`, {
    method: "POST",
    body: [clientRole],
  });
  if (!addRes.ok) {
    throw new Error(`не удалось добавить роль client по умолчанию (${addRes.status})`);
  }
}

async function main() {
  console.log(`Синхронизация настроек Keycloak (${KEYCLOAK}, область ${REALM})...`);
  const token = await adminToken();
  await ensureWebClient(token);
  await ensureGatewayAdminClient(token);
  await ensureUserProfile(token);
  await ensureDefaultClientRole(token);
  await syncRealmSmtp(token);
  console.log("  клиенты web и gateway-admin готовы.");
}

main().catch((error) => {
  console.error("ОШИБКА синхронизации Keycloak:", error.message);
  process.exitCode = 1;
});
