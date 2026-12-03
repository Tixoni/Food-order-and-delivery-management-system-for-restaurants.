import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { Inject, Injectable, type OnApplicationShutdown } from "@nestjs/common";
import { createLogger, type Logger } from "@food-delivery/shared";
import { ResilientRedisClient } from "@food-delivery/service-kit";
import { GATEWAY_CONFIG, type GatewayConfig } from "../config/configuration";

export type VerifyCodeOutcome =
  { ok: true; userId: string } | { ok: false; reason: "invalid" | "expired" | "too-many-attempts" };

export interface VerificationCodeStore {
  issue(email: string, userId: string): Promise<string>;
  verify(email: string, code: string): Promise<VerifyCodeOutcome>;
}

export const VERIFICATION_CODE_STORE = Symbol("VerificationCodeStore");

interface StoredCode {
  userId: string;
  hash: string;
  attempts: number;
  expiresAt: number;
}

const CODE_TTL_SECONDS = 60 * 60;
const MAX_ATTEMPTS = 5;

function hashCode(email: string, code: string): string {
  return createHash("sha256").update(`${email}:${code}`).digest("hex");
}

function hashesEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Хранилище одноразовых 6-значных кодов подтверждения e-mail (AUTH-1).
 *
 * Основное хранилище — общий Redis (работает на нескольких репликах шлюза),
 * при недоступности Redis используется резерв в памяти процесса.
 */
@Injectable()
export class RedisVerificationCodeStore implements VerificationCodeStore, OnApplicationShutdown {
  private readonly redis: ResilientRedisClient;
  private readonly fallback = new Map<string, StoredCode>();
  private readonly logger: Logger;

  constructor(@Inject(GATEWAY_CONFIG) config: GatewayConfig) {
    this.logger = createLogger({ service: "gateway", level: config.logLevel }).child({
      component: "verification-codes",
    });
    this.redis = new ResilientRedisClient({
      host: config.redis.host,
      port: config.redis.port,
      commandTimeoutMs: 500,
      onError: (error) => this.logger.warn("Redis кодов недоступен", { error: error.message }),
    });
  }

  async issue(email: string, userId: string): Promise<string> {
    const code = String(randomInt(100_000, 1_000_000));
    const record: StoredCode = {
      userId,
      hash: hashCode(email, code),
      attempts: 0,
      expiresAt: Date.now() + CODE_TTL_SECONDS * 1000,
    };
    await this.write(email, record, CODE_TTL_SECONDS);
    return code;
  }

  async verify(email: string, code: string): Promise<VerifyCodeOutcome> {
    const record = await this.read(email);
    if (!record || record.expiresAt <= Date.now()) {
      await this.remove(email);
      return { ok: false, reason: "expired" };
    }

    if (record.attempts >= MAX_ATTEMPTS) {
      await this.remove(email);
      return { ok: false, reason: "too-many-attempts" };
    }

    const candidate = hashCode(email, code);
    if (hashesEqual(record.hash, candidate)) {
      await this.remove(email);
      return { ok: true, userId: record.userId };
    }

    const nextAttempts = record.attempts + 1;
    if (nextAttempts >= MAX_ATTEMPTS) {
      await this.remove(email);
      return { ok: false, reason: "too-many-attempts" };
    }

    const remainingSeconds = Math.max(1, Math.ceil((record.expiresAt - Date.now()) / 1000));
    await this.write(email, { ...record, attempts: nextAttempts }, remainingSeconds);
    return { ok: false, reason: "invalid" };
  }

  async onApplicationShutdown(): Promise<void> {
    this.redis.disconnect();
  }

  private key(email: string): string {
    return `gateway:auth:verify:${email}`;
  }

  private async read(email: string): Promise<StoredCode | null> {
    const client = this.redis.readyClient;
    if (client) {
      try {
        const raw = await client.get(this.key(email));
        return raw ? (JSON.parse(raw) as StoredCode) : null;
      } catch {
        // Падаем на локальный резерв
      }
    }
    return this.fallback.get(email) ?? null;
  }

  private async write(email: string, record: StoredCode, ttlSeconds: number): Promise<void> {
    const client = this.redis.readyClient;
    if (client) {
      try {
        await client.set(this.key(email), JSON.stringify(record), "EX", ttlSeconds);
        return;
      } catch {
        // Падаем на локальный резерв
      }
    }
    this.fallback.set(email, record);
  }

  private async remove(email: string): Promise<void> {
    this.fallback.delete(email);
    const client = this.redis.readyClient;
    if (client) {
      await client.del(this.key(email)).catch(() => undefined);
    }
  }
}
