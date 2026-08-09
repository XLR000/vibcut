import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ProviderCredentialVault,
  type SafeStoragePort
} from "./providerCredentialVault";

let appDataDir: string;

beforeEach(() => {
  appDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-provider-vault-"));
});

afterEach(() => {
  fs.rmSync(appDataDir, { recursive: true, force: true });
});

describe("ProviderCredentialVault", () => {
  it("persists only the encrypted credential and reads it back", async () => {
    const vault = new ProviderCredentialVault({ appDataDir, safeStorage: createSafeStorage() });

    await vault.save("claude-code", "vault-input");

    const credentialPath = path.join(appDataDir, "credentials", "provider-claude-code.bin");
    expect(vault.has("claude-code")).toBe(true);
    expect(fs.readFileSync(credentialPath).includes(Buffer.from("vault-input"))).toBe(false);
    expect(fs.statSync(credentialPath).mode & 0o777).toBe(0o600);
    expect(fs.statSync(path.dirname(credentialPath)).mode & 0o777).toBe(0o700);
    await expect(vault.read("claude-code")).resolves.toBe("vault-input");
  });

  it("atomically replaces an existing encrypted credential", async () => {
    const vault = new ProviderCredentialVault({ appDataDir, safeStorage: createSafeStorage() });
    const credentialPath = path.join(appDataDir, "credentials", "provider-openai.bin");

    await vault.save("openai", "first-value");
    const originalCiphertext = fs.readFileSync(credentialPath);
    await vault.save("openai", "second-value");

    expect(fs.readFileSync(credentialPath)).not.toEqual(originalCiphertext);
    expect(fs.readdirSync(path.dirname(credentialPath))).toEqual(["provider-openai.bin"]);
    await expect(vault.read("openai")).resolves.toBe("second-value");
  });

  it("removes a credential", async () => {
    const vault = new ProviderCredentialVault({ appDataDir, safeStorage: createSafeStorage() });

    await vault.save("qwen", "remove-this");
    vault.remove("qwen");

    expect(vault.has("qwen")).toBe(false);
    await expect(vault.read("qwen")).resolves.toBeNull();
  });

  it.each(["", " ", "../escape", "nested/provider", "nested\\provider"])(
    "rejects unsafe provider ID %j",
    async (providerId) => {
      const vault = new ProviderCredentialVault({ appDataDir, safeStorage: createSafeStorage() });

      expect(() => vault.has(providerId)).toThrow("Invalid provider ID");
      expect(() => vault.remove(providerId)).toThrow("Invalid provider ID");
      await expect(vault.save(providerId, "vault-input")).rejects.toThrow("Invalid provider ID");
      await expect(vault.read(providerId)).rejects.toThrow("Invalid provider ID");
    }
  );

  it("refuses to save when encrypted storage is unavailable", async () => {
    const vault = new ProviderCredentialVault({
      appDataDir,
      safeStorage: createSafeStorage({ available: false })
    });

    await expect(vault.save("openai", "vault-input")).rejects.toThrow(
      "Secure credential storage is unavailable"
    );
    expect(vault.has("openai")).toBe(false);
  });

  it("reports corrupt encrypted data without exposing the credential", async () => {
    const vault = new ProviderCredentialVault({ appDataDir, safeStorage: createSafeStorage() });
    const credentialPath = path.join(appDataDir, "credentials", "provider-openai.bin");
    await vault.save("openai", "never-disclose");
    fs.writeFileSync(credentialPath, Buffer.from("not-a-valid-ciphertext"), { mode: 0o600 });

    let error!: Error;
    try {
      await vault.read("openai");
    } catch (reason) {
      error = reason as Error;
    }

    expect(error.message).toBe("Unable to decrypt provider credential");
    expect(error.message).not.toContain("never-disclose");
  });
});

function createSafeStorage(options: { available?: boolean } = {}): SafeStoragePort {
  const credentials = new Map<string, string>();
  let sequence = 0;

  return {
    async isAsyncEncryptionAvailable(): Promise<boolean> {
      return options.available ?? true;
    },
    async encryptString(credential: string): Promise<Buffer> {
      const ciphertext = Buffer.from(`encrypted-${++sequence}`);
      credentials.set(ciphertext.toString("hex"), credential);
      return ciphertext;
    },
    async decryptString(ciphertext: Buffer): Promise<string> {
      const credential = credentials.get(ciphertext.toString("hex"));
      if (!credential) throw new Error("cannot decrypt never-disclose");
      return credential;
    }
  };
}
