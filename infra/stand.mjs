/**
 * Единый скрипт запуска и остановки локального стенда food-delivery.
 *
 * Поднимает инфраструктуру (PostgreSQL + PostGIS, Redis, Kafka, Keycloak, Mailpit),
 * применяет миграции, при необходимости наполняет каталог ресторанами Москвы,
 * привязывает роли сотрудников в Keycloak и запускает сервисы за nginx.
 *
 * Примеры:
 *   npm run stand:up                  — собрать и поднять стенд
 *   npm run stand:up -- --no-build    — быстрый запуск без пересборки образов
 *   npm run stand:up -- --seed        — пересоздать данные каталога и курьеров
 *   npm run stand:up -- --full        — поднять вместе с Grafana, Jaeger и OSRM
 *   npm run stand:up -- --reset       — полный сброс томов и запуск с нуля
 *   npm run stand:up -- --open        — открыть витрину в браузере после старта
 *   npm run stand:down                — остановить все контейнеры стенда
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const COMPOSE_FILE = path.join(ROOT, "infra", "compose", "docker-compose.yml");
const OSRM_READY_MARKER = path.join(ROOT, "infra", "osrm", "data", "Moscow.osrm.mldgr");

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

const fileEnv = loadDotEnv();
const env = { ...fileEnv, ...process.env };

const PORTS = {
  web: env.WEB_PORT ?? "13080",
  postgres: env.POSTGRES_PORT ?? "15432",
  keycloak: env.KEYCLOAK_PORT ?? "18080",
  mailpit: env.MAILPIT_PORT ?? "18025",
  grafana: env.GRAFANA_PORT ?? "13030",
  jaeger: env.JAEGER_PORT ?? "13686",
};

function parseArgs(argv) {
  const flags = new Set(argv);
  return {
    help: flags.has("--help") || flags.has("-h"),
    stop: flags.has("--stop") || flags.has("down") || flags.has("stop"),
    reset: flags.has("--reset"),
    seed: flags.has("--seed"),
    noBuild: flags.has("--no-build"),
    geo: flags.has("--geo"),
    noGeo: flags.has("--no-geo"),
    obs: flags.has("--obs") || flags.has("--observability"),
    full: flags.has("--full"),
    open: flags.has("--open"),
  };
}

function printHelp() {
  console.log(`Запуск локального стенда food-delivery

Использование:
  npm run stand:up -- [флаги]
  npm run stand:down

Флаги:
  --seed         пересоздать каталог ресторанов и курьеров (npm run db:seed)
  --no-build     не пересобирать Docker-образы (быстрый повторный запуск)
  --geo          включить маршрутизатор OSRM (включается сам, если карта готова)
  --no-geo       не запускать OSRM даже при готовой карте
  --obs          добавить стек наблюдаемости (Grafana, Loki, Alloy, Jaeger)
  --full         поднять полный профиль (приложения + OSRM + наблюдаемость)
  --reset        удалить тома БД/Keycloak/Kafka и поднять чистый стенд
  --open         открыть http://localhost:${PORTS.web} в браузере после запуска
  --stop         остановить все контейнеры стенда
  -h, --help     показать эту справку`);
}

function run(command, args, { quiet = false } = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    env,
    stdio: quiet ? "pipe" : "inherit",
    shell: false,
  });
  if (result.error) {
    throw new Error(`не удалось выполнить ${command}: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const stderr = quiet ? result.stderr?.toString("utf8").trim() : "";
    throw new Error(
      `команда «${command} ${args.join(" ")}» завершилась с кодом ${result.status}` +
        (stderr ? `: ${stderr}` : ""),
    );
  }
}

const ENV_FILE = path.join(ROOT, ".env");

function compose(profiles, composeArgs) {
  const args = ["compose"];
  if (existsSync(ENV_FILE)) {
    args.push("--env-file", ENV_FILE);
  }
  args.push("-f", COMPOSE_FILE);
  for (const profile of profiles) {
    args.push("--profile", profile);
  }
  args.push(...composeArgs);
  run("docker", args);
}

function assertDockerReady() {
  try {
    execFileSync("docker", ["info"], { stdio: "ignore" });
  } catch {
    throw new Error(
      "Docker не запущен или недоступен. Откройте Docker Desktop и повторите попытку.",
    );
  }
}

async function hasSeededRestaurants() {
  const client = new pg.Client({
    host: env.POSTGRES_HOST ?? "localhost",
    port: Number(PORTS.postgres),
    user: env.POSTGRES_USER ?? "app",
    password: env.POSTGRES_PASSWORD ?? "app",
    database: env.CATALOG_DB ?? "catalog_db",
  });
  await client.connect();
  try {
    const { rows } = await client.query(`SELECT COUNT(*)::int AS count FROM restaurants`);
    return rows[0].count > 0;
  } finally {
    await client.end();
  }
}

async function waitForStand(timeoutMs = 120_000) {
  const baseUrl = `http://localhost:${PORTS.web}`;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    try {
      const health = await fetch(`${baseUrl}/healthz`, { signal: AbortSignal.timeout(2000) });
      if (health.ok) {
        const gql = await fetch(`${baseUrl}/graphql`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query: "{ restaurants(page: 1, pageSize: 1) { total } }" }),
          signal: AbortSignal.timeout(3000),
        });
        if (gql.ok) {
          const body = await gql.json();
          if (body?.data?.restaurants) return body.data.restaurants.total;
        }
      }
    } catch {
      // Сервисы ещё прогреваются
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }

  throw new Error(
    `стенд не ответил на ${baseUrl}/graphql за ${Math.round(timeoutMs / 1000)} с — проверьте npm run env:logs`,
  );
}

function openBrowser(url) {
  if (process.platform === "win32") {
    spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
  } else if (process.platform === "darwin") {
    spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
  } else {
    spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
  }
}

const BUILD_SERVICES = ["catalog", "gateway", "proxy", "order", "payment", "delivery"];

function buildServicesSequentially(profiles) {
  for (const [index, service] of BUILD_SERVICES.entries()) {
    console.log(`  [${index + 1}/${BUILD_SERVICES.length}] Сборка образа ${service}...`);
    try {
      compose(profiles, ["build", service]);
    } catch (firstError) {
      console.warn(`  Повторная попытка сборки ${service} после сбоя сети...`);
      try {
        compose(profiles, ["build", service]);
      } catch {
        throw firstError;
      }
    }
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  assertDockerReady();

  if (options.stop) {
    console.log("Останавливаем стенд food-delivery...");
    compose(["full"], ["down"]);
    console.log("Стенд остановлен.");
    return;
  }

  const osrmPrepared = existsSync(OSRM_READY_MARKER);
  const useGeo = !options.noGeo && (options.geo || options.full || osrmPrepared);
  const useObs = options.obs || options.full;

  if (options.geo && !osrmPrepared) {
    throw new Error("карта OSRM не подготовлена: сначала выполните npm run osrm:prepare");
  }

  if (options.reset) {
    console.log("\n[1/6] Полный сброс томов...");
    compose(["full"], ["down", "-v"]);
  }

  console.log(
    "\n[1/5] Поднимаем базовую инфраструктуру (PostgreSQL, Redis, Kafka, Keycloak, Mailpit)...",
  );
  compose(["auth"], ["up", "-d", "--wait"]);

  console.log("\n[2/5] Применяем миграции всех баз...");
  run(process.execPath, [path.join(ROOT, "infra", "migrations", "migrate.mjs")]);

  const needSeed = options.seed || options.reset || !(await hasSeededRestaurants());
  if (needSeed) {
    console.log("\n[3/5] Наполняем каталог ресторанами Москвы и курьерами...");
    run(process.execPath, [path.join(ROOT, "infra", "seed", "seed.mjs")]);
  } else {
    console.log(
      "\n[3/5] База уже наполнена — пропускаем seed (для пересоздания передайте --seed).",
    );
  }

  console.log("\n[4/5] Синхронизируем Keycloak (регистрация, SMTP) и привязываем сотрудников...");
  run(process.execPath, [path.join(ROOT, "infra", "keycloak", "sync-realm.mjs")]);
  run(process.execPath, [path.join(ROOT, "infra", "keycloak", "bind-staff.mjs")]);

  const appProfiles = ["apps"];
  if (useGeo) appProfiles.push("geo");
  if (useObs) appProfiles.push("observability");

  console.log(
    `\n[5/5] Запускаем сервисы (профили: ${appProfiles.join(", ")}${options.noBuild ? ", без пересборки" : ", последовательная сборка с кэшем npm"})...`,
  );
  if (!options.noBuild) {
    buildServicesSequentially(appProfiles);
  }
  compose(appProfiles, ["up", "-d"]);

  console.log("\nЖдём готовности витрины и GraphQL-шлюза...");
  const totalRestaurants = await waitForStand();

  const webUrl = `http://localhost:${PORTS.web}`;
  console.log(`\nГотово! Стенд запущен (в каталоге активных ресторанов: ${totalRestaurants}).\n`);
  console.log(`  Витрина клиента:  ${webUrl}`);
  console.log(`  Кухня:            ${webUrl}/kitchen`);
  console.log(`  Курьер:           ${webUrl}/courier`);
  console.log(`  Меню / Зоны:      ${webUrl}/manage/menu  |  ${webUrl}/manage/zone`);
  console.log(`  Админ ресторанов: ${webUrl}/admin/restaurants`);
  console.log(`  Mailpit (почта):  http://localhost:${PORTS.mailpit}`);
  console.log(`  Keycloak:         http://localhost:${PORTS.keycloak}`);
  if (useObs) {
    console.log(`  Grafana:          http://localhost:${PORTS.grafana}`);
    console.log(`  Jaeger:           http://localhost:${PORTS.jaeger}`);
  }
  console.log(
    "\nТестовые роли: client@food.local, kitchen@food.local, courier@food.local, manager@food.local, admin@food.local",
  );
  console.log("Остановить стенд: npm run stand:down");

  if (options.open) {
    openBrowser(webUrl);
  }
}

main().catch((error) => {
  console.error("\nОШИБКА запуска стенда:", error.message);
  process.exitCode = 1;
});
