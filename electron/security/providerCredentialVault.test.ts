import fs from "node:fs";
import fsPromises from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ProviderCredentialVault,
  type ProviderCredentialFileOperations
} from "./providerCredentialVault";

let appDataDir: string;

beforeEach(() => {
  appDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-provider-vault-"));
});

afterEach(() => {
  fs.rmSync(appDataDir, { recursive: true, force: true });
});

describe("ProviderCredentialVault", () => {
  it("persists the exact encrypted bytes and decrypts them through a new vault instance", async () => {
    const encryptedCredential = Buffer.from([0, 255, 12, 128, 42]);
    const safeStorage = createSafeStorage({ encryptedCredentials: [encryptedCredential] });
    const vault = new ProviderCredentialVault({ appDataDir, safeStorage });

    await vault.save("claude-code", "vault-input");

    const credentialPath = path.join(appDataDir, "credentials", "provider-claude-code.bin");
    expect(vault.has("claude-code")).toBe(true);
    expect(safeStorage.encryptStringAsync).toHaveBeenCalledOnce();
    expect(safeStorage.encryptStringAsync).toHaveBeenCalledWith("vault-input");
    expect(fs.readFileSync(credentialPath)).toEqual(encryptedCredential);
    expect(fs.readFileSync(credentialPath).includes(Buffer.from("vault-input"))).toBe(false);
    expect(fs.statSync(credentialPath).mode & 0o777).toBe(0o600);
    expect(fs.statSync(path.dirname(credentialPath)).mode & 0o777).toBe(0o700);

    const reader = new ProviderCredentialVault({ appDataDir, safeStorage });
    await expect(reader.read("claude-code")).resolves.toBe("vault-input");
    expect(safeStorage.decryptStringAsync).toHaveBeenCalledOnce();
    expect(safeStorage.decryptStringAsync).toHaveBeenCalledWith(encryptedCredential);
  });

  it("uses Electron's asynchronous encryption port without invoking synchronous methods", async () => {
    const encryptedCredential = Buffer.from([1, 2, 3]);
    const safeStorage = {
      isAsyncEncryptionAvailable: vi.fn(async (): Promise<boolean> => true),
      encryptStringAsync: vi.fn(async (): Promise<Buffer> => encryptedCredential),
      decryptStringAsync: vi.fn(async (): Promise<string> => "vault-input"),
      encryptString: vi.fn(async () => {
        throw new Error("synchronous encrypt wrapper used");
      }),
      decryptString: vi.fn(async () => {
        throw new Error("synchronous decrypt wrapper used");
      })
    };
    const vault = new ProviderCredentialVault({ appDataDir, safeStorage });

    await vault.save("openai", "vault-input");
    await expect(vault.read("openai")).resolves.toBe("vault-input");

    expect(safeStorage.isAsyncEncryptionAvailable).toHaveBeenCalled();
    expect(safeStorage.encryptStringAsync).toHaveBeenCalledWith("vault-input");
    expect(safeStorage.decryptStringAsync).toHaveBeenCalledWith(encryptedCredential);
    expect(safeStorage.encryptString).not.toHaveBeenCalled();
    expect(safeStorage.decryptString).not.toHaveBeenCalled();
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

  it.each(["write", "rename"] as const)(
    "preserves the existing credential and cleans up temporary files when %s fails",
    async (failurePoint) => {
      const safeStorage = createSafeStorage();
      const originalVault = new ProviderCredentialVault({ appDataDir, safeStorage });
      const credentialPath = path.join(appDataDir, "credentials", "provider-openai.bin");
      await originalVault.save("openai", "first-value");
      const originalCiphertext = fs.readFileSync(credentialPath);

      const fileOperations = createFailingFileOperations(failurePoint);
      const vault = new ProviderCredentialVault({ appDataDir, safeStorage, fileOperations });

      await expect(vault.save("openai", "second-value")).rejects.toThrow(
        "Unable to persist provider credential"
      );

      expect(fs.readFileSync(credentialPath)).toEqual(originalCiphertext);
      expect(fs.readdirSync(path.dirname(credentialPath))).toEqual(["provider-openai.bin"]);
      await expect(
        new ProviderCredentialVault({ appDataDir, safeStorage }).read("openai")
      ).resolves.toBe("first-value");
    }
  );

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

function createSafeStorage(options: {
  available?: boolean;
  encryptedCredentials?: Buffer[];
} = {}) {
  const credentials = new Map<string, string>();
  const encryptedCredentials = [...(options.encryptedCredentials ?? [])];
  let sequence = 0;

  return {
    isAsyncEncryptionAvailable: vi.fn(async (): Promise<boolean> => {
      return options.available ?? true;
    }),
    encryptStringAsync: vi.fn(async (credential: string): Promise<Buffer> => {
      const ciphertext = encryptedCredentials.shift() ?? Buffer.from(`encrypted-${++sequence}`);
      credentials.set(ciphertext.toString("hex"), credential);
      return ciphertext;
    }),
    decryptStringAsync: vi.fn(async (ciphertext: Buffer): Promise<string> => {
      const credential = credentials.get(ciphertext.toString("hex"));
      if (!credential) throw new Error("cannot decrypt never-disclose");
      return credential;
    })
  };
}

function createFailingFileOperations(
  failurePoint: "write" | "rename"
): ProviderCredentialFileOperations {
  return {
    async writeFile(filePath, data, options): Promise<void> {
      if (failurePoint === "write") throw new Error("temporary write failed");
      await fsPromises.writeFile(filePath, data, options);
    },
    async rename(oldPath, newPath): Promise<void> {
      if (failurePoint === "rename") throw new Error("rename failed");
      await fsPromises.rename(oldPath, newPath);
    },
    async unlink(filePath): Promise<void> {
      await fsPromises.unlink(filePath);
    }
  };
}
