import { ValidationError } from "@food-delivery/shared";
import { loadConfig } from "../config/configuration";
import type { AccountDirectory, AccountRecord, NewAccount } from "./keycloak-admin.client";
import { RegistrationService } from "./registration.service";
import type { EmailSender } from "./smtp.mailer";
import type { VerificationCodeStore, VerifyCodeOutcome } from "./verification-code.store";

class FakeDirectory implements AccountDirectory {
  readonly accounts = new Map<string, AccountRecord & { password: string }>();

  async create(account: NewAccount): Promise<string | null> {
    if (this.accounts.has(account.email)) return null;
    const id = `user-${this.accounts.size + 1}`;
    this.accounts.set(account.email, { id, emailVerified: false, password: account.password });
    return id;
  }

  async findByEmail(email: string): Promise<AccountRecord | null> {
    return this.accounts.get(email) ?? null;
  }

  async sendVerificationEmail(): Promise<void> {}

  async markEmailVerified(userId: string): Promise<void> {
    for (const account of this.accounts.values()) {
      if (account.id === userId) account.emailVerified = true;
    }
  }
}

class FakeCodeStore implements VerificationCodeStore {
  readonly records = new Map<string, { userId: string; code: string; attempts: number }>();
  private counter = 100000;

  async issue(email: string, userId: string): Promise<string> {
    this.counter += 1;
    const code = String(this.counter);
    this.records.set(email, { userId, code, attempts: 0 });
    return code;
  }

  async verify(email: string, code: string): Promise<VerifyCodeOutcome> {
    const rec = this.records.get(email);
    if (!rec) return { ok: false, reason: "expired" };
    if (rec.code === code) {
      this.records.delete(email);
      return { ok: true, userId: rec.userId };
    }
    rec.attempts += 1;
    if (rec.attempts >= 5) {
      this.records.delete(email);
      return { ok: false, reason: "too-many-attempts" };
    }
    return { ok: false, reason: "invalid" };
  }
}

class FakeMailer implements EmailSender {
  readonly sent: Array<{ to: string; code: string }> = [];

  async sendVerificationCode(to: string, code: string): Promise<void> {
    this.sent.push({ to, code });
  }
}

describe("RegistrationService (AUTH-1)", () => {
  let directory: FakeDirectory;
  let codes: FakeCodeStore;
  let mailer: FakeMailer;
  let service: RegistrationService;

  beforeEach(() => {
    directory = new FakeDirectory();
    codes = new FakeCodeStore();
    mailer = new FakeMailer();
    service = new RegistrationService(directory, codes, mailer, {
      ...loadConfig(),
      logLevel: "error",
    });
  });

  it("creates the account and sends a 6-digit verification code", async () => {
    const result = await service.register({
      email: "  Anna@Example.com ",
      password: "long-enough",
      name: "Анна",
    });

    expect(result).toEqual({ status: "verification-sent", email: "anna@example.com" });
    expect(directory.accounts.get("anna@example.com")?.emailVerified).toBe(false);
    expect(mailer.sent).toEqual([{ to: "anna@example.com", code: "100001" }]);
  });

  it("verifies the account when the 6-digit code matches", async () => {
    await service.register({ email: "anna@example.com", password: "long-enough" });
    const sentCode = mailer.sent[0].code;

    const confirmed = await service.confirm("anna@example.com", sentCode);

    expect(confirmed).toEqual({ status: "verified", email: "anna@example.com" });
    expect(directory.accounts.get("anna@example.com")?.emailVerified).toBe(true);
  });

  it("rejects wrong, malformed, or expired verification codes", async () => {
    await service.register({ email: "anna@example.com", password: "long-enough" });

    await expect(service.confirm("anna@example.com", "123")).rejects.toThrow(ValidationError);
    await expect(service.confirm("anna@example.com", "999999")).rejects.toThrow(
      "неверный код подтверждения",
    );
    await expect(service.confirm("unknown@example.com", "100001")).rejects.toThrow(
      "код подтверждения истёк",
    );
  });

  it("answers the same for a taken address and resends only while unverified", async () => {
    await service.register({ email: "anna@example.com", password: "long-enough" });
    const again = await service.register({ email: "anna@example.com", password: "other-pass" });

    expect(again).toEqual({ status: "verification-sent", email: "anna@example.com" });
    expect(mailer.sent).toHaveLength(2);
    expect(directory.accounts.get("anna@example.com")?.password).toBe("long-enough");

    await service.confirm("anna@example.com", mailer.sent[1].code);
    await service.register({ email: "anna@example.com", password: "long-enough" });
    expect(mailer.sent).toHaveLength(2);
  });

  it("does not reveal unknown addresses on resend", async () => {
    await expect(service.resend("nobody@example.com")).resolves.toEqual({
      status: "verification-sent",
      email: "nobody@example.com",
    });
    expect(mailer.sent).toHaveLength(0);
  });

  it.each([
    [{ email: "not-an-email", password: "long-enough" }, "e-mail"],
    [{ email: "anna@example.com", password: "short" }, "не меньше 8"],
    [{ email: "anna.petrova@example.com", password: "Anna.Petrova" }, "не должен совпадать"],
    [{ email: "anna@example.com", password: "long-enough", name: "я".repeat(101) }, "имя"],
  ])("rejects invalid input %#", async (input, message) => {
    await expect(service.register(input)).rejects.toThrow(ValidationError);
    await expect(service.register(input)).rejects.toThrow(message);
    expect(directory.accounts.size).toBe(0);
  });
});
