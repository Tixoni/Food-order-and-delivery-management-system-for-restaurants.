import { Inject, Injectable } from "@nestjs/common";
import { ValidationError, createLogger, type Logger } from "@food-delivery/shared";
import { GATEWAY_CONFIG, type GatewayConfig } from "../config/configuration";
import { ACCOUNT_DIRECTORY, type AccountDirectory } from "./keycloak-admin.client";
import { EMAIL_SENDER, type EmailSender } from "./smtp.mailer";
import { VERIFICATION_CODE_STORE, type VerificationCodeStore } from "./verification-code.store";

/**
 * Регистрация клиента с подтверждением e-mail по 6-значному коду (AUTH-1).
 *
 * Ответ на регистрацию и повторную отправку одинаков, занят адрес или
 * свободен: «письмо отправлено». Так форма не подсказывает, кто уже
 * пользуется сервисом.
 *
 * Код подтверждения хранится в Redis в виде SHA-256 хеша (15 минут,
 * не более 5 неверных попыток) и отправляется через настроенный SMTP
 * (реальная почта Mail.ru / Яндекс / Gmail или локальный Mailpit).
 */

export interface RegistrationInput {
  email?: string;
  password?: string;
  name?: string;
}

export interface RegistrationResult {
  status: "verification-sent";
  email: string;
}

export interface ConfirmVerificationResult {
  status: "verified";
  email: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE = /^\d{6}$/;
const MIN_PASSWORD = 8;
const MAX_NAME = 100;

@Injectable()
export class RegistrationService {
  private readonly logger: Logger;

  constructor(
    @Inject(ACCOUNT_DIRECTORY) private readonly accounts: AccountDirectory,
    @Inject(VERIFICATION_CODE_STORE) private readonly codes: VerificationCodeStore,
    @Inject(EMAIL_SENDER) private readonly mailer: EmailSender,
    @Inject(GATEWAY_CONFIG) config: GatewayConfig,
  ) {
    this.logger = createLogger({ service: "gateway", level: config.logLevel }).child({
      component: "registration",
    });
  }

  async register(input: RegistrationInput): Promise<RegistrationResult> {
    const email = normalizeEmail(input.email);
    const password = input.password ?? "";
    const name = input.name?.trim() || undefined;

    if (password.length < MIN_PASSWORD) {
      throw new ValidationError(
        `пароль слишком короткий: нужно не меньше ${MIN_PASSWORD} символов`,
      );
    }
    if (password.toLowerCase() === email || password.toLowerCase() === email.split("@")[0]) {
      throw new ValidationError("пароль не должен совпадать с e-mail");
    }
    if (name && name.length > MAX_NAME) {
      throw new ValidationError(`имя длиннее ${MAX_NAME} символов`);
    }

    const created = await this.accounts.create({ email, password, firstName: name });
    if (created) {
      await this.sendCode(email, created);
      this.logger.info("зарегистрирован клиент, отправлен код подтверждения", {
        userId: created,
      });
    } else {
      await this.resendIfUnverified(email);
    }

    return { status: "verification-sent", email };
  }

  /** Повторная отправка 6-значного кода: ответ не раскрывает, существует ли адрес. */
  async resend(rawEmail: string | undefined): Promise<RegistrationResult> {
    const email = normalizeEmail(rawEmail);
    await this.resendIfUnverified(email);
    return { status: "verification-sent", email };
  }

  /** Подтверждение почты по 6-значному коду из письма. */
  async confirm(
    rawEmail: string | undefined,
    rawCode: string | undefined,
  ): Promise<ConfirmVerificationResult> {
    const email = normalizeEmail(rawEmail);
    const code = (rawCode ?? "").replace(/\s+/g, "");
    if (!CODE.test(code)) {
      throw new ValidationError("введите 6-значный код из письма");
    }

    const result = await this.codes.verify(email, code);
    if (!result.ok) {
      if (result.reason === "too-many-attempts") {
        throw new ValidationError("слишком много неверных попыток — запросите новый код");
      }
      if (result.reason === "expired") {
        throw new ValidationError("код подтверждения истёк или не запрашивался — запросите новый");
      }
      throw new ValidationError("неверный код подтверждения");
    }

    await this.accounts.markEmailVerified(result.userId);
    this.logger.info("e-mail клиента подтверждён по коду", { userId: result.userId });
    return { status: "verified", email };
  }

  private async resendIfUnverified(email: string): Promise<void> {
    const account = await this.accounts.findByEmail(email);
    if (!account || account.emailVerified) return;

    await this.sendCode(email, account.id);
    this.logger.info("повторно отправлен код подтверждения", { userId: account.id });
  }

  private async sendCode(email: string, userId: string): Promise<void> {
    const code = await this.codes.issue(email, userId);
    await this.mailer.sendVerificationCode(email, code);
  }
}

function normalizeEmail(raw: string | undefined): string {
  const email = raw?.trim().toLowerCase() ?? "";
  if (!EMAIL.test(email) || email.length > 254) {
    throw new ValidationError("укажите e-mail вида name@example.com");
  }
  return email;
}
