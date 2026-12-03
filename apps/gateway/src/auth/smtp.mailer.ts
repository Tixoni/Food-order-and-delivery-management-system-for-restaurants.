import { randomUUID } from "node:crypto";
import { Inject, Injectable, type OnApplicationShutdown } from "@nestjs/common";
import nodemailer, { type Transporter } from "nodemailer";
import { ExternalServiceError, createLogger, type Logger } from "@food-delivery/shared";
import { GATEWAY_CONFIG, type GatewayConfig } from "../config/configuration";

export interface EmailSender {
  sendVerificationCode(to: string, code: string): Promise<void>;
}

export const EMAIL_SENDER = Symbol("EmailSender");

function domainOf(address: string): string {
  const at = address.lastIndexOf("@");
  return at > 0 ? address.slice(at + 1).trim() : "localhost";
}

@Injectable()
export class SmtpMailer implements EmailSender, OnApplicationShutdown {
  private readonly logger: Logger;
  private readonly transporter: Transporter;
  private readonly senderDomain: string;

  constructor(@Inject(GATEWAY_CONFIG) private readonly config: GatewayConfig) {
    this.logger = createLogger({ service: "gateway", level: config.logLevel }).child({
      component: "smtp-mailer",
    });

    const { host, port, ssl, starttls, user, password, from } = config.smtp;
    this.senderDomain = domainOf(from);

    this.transporter = nodemailer.createTransport({
      pool: true,
      maxConnections: 3,
      maxMessages: 100,
      host,
      port,
      secure: ssl,
      requireTLS: !ssl && starttls,
      name: this.senderDomain,
      connectionTimeout: 12_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
      ...(user && password ? { auth: { user, pass: password } } : {}),
    });
  }

  async sendVerificationCode(to: string, code: string): Promise<void> {
    const { host, port, from, fromName } = this.config.smtp;
    const messageId = `<${randomUUID()}@${this.senderDomain}>`;
    const subject = `Код подтверждения ${code} — Умами`;

    const text = [
      "Ваш код подтверждения регистрации в «Умами»:",
      "",
      `    ${code}`,
      "",
      "Код действует 60 минут. Введите его на странице регистрации.",
      "Если вы не регистрировались — просто проигнорируйте это письмо.",
    ].join("\n");

    const html = `<!doctype html>
<html lang="ru">
  <body style="margin:0;padding:24px;background:#f6f4f1;font-family:Inter,'Segoe UI',Arial,sans-serif;color:#1c1b1a;">
    <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;padding:28px;border:1px solid #e6e1da;">
      <p style="margin:0 0 12px;font-size:20px;font-weight:700;">Умами — доставка еды</p>
      <p style="margin:0 0 18px;font-size:15px;line-height:1.5;color:#4a4642;">
        Ваш код подтверждения регистрации:
      </p>
      <div style="margin:0 0 18px;padding:16px;border-radius:12px;background:#191716;color:#ff986e;font-size:32px;font-weight:700;letter-spacing:8px;text-align:center;font-family:Consolas,Menlo,monospace;">
        ${code}
      </div>
      <p style="margin:0;font-size:13px;line-height:1.5;color:#736d67;">
        Код действует 60 минут. Введите его на странице регистрации. Если вы не запрашивали код, просто проигнорируйте это письмо.
      </p>
    </div>
  </body>
</html>`;

    try {
      const info = await this.transporter.sendMail({
        from: { name: fromName, address: from },
        to,
        subject,
        text,
        html,
        messageId,
      });

      this.logger.info("письмо с кодом принято SMTP-сервером", {
        host,
        port,
        messageId: info.messageId,
        response: info.response,
        accepted: info.accepted?.length ?? 0,
        rejected: info.rejected?.length ?? 0,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.error("не удалось отправить письмо с кодом", undefined, {
        host,
        port,
        reason,
      });
      throw new ExternalServiceError("не удалось отправить письмо с кодом подтверждения");
    }
  }

  onApplicationShutdown(): void {
    this.transporter.close();
  }
}
