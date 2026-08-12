import { randomUUID } from "node:crypto";
import fs from "node:fs";
import fsPromises from "node:fs/promises";
import path from "node:path";

const PROVIDER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export interface SafeStoragePort {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(plaintext: string): Promise<Buffer>;
  decryptStringAsync(ciphertext: Buffer): Promise<string>;
}

export interface ProviderCredentialFileOperations {
  writeFile(filePath: fs.PathLike, data: Uint8Array, options: fs.WriteFileOptions): Promise<void>;
  rename(oldPath: fs.PathLike, newPath: fs.PathLike): Promise<void>;
  unlink(filePath: fs.PathLike): Promise<void>;
}

export interface ProviderCredentialVaultOptions {
  appDataDir: string;
  safeStorage: SafeStoragePort;
  fileOperations?: ProviderCredentialFileOperations;
}

export class ProviderCredentialVault {
  private readonly appDataDir: string;
  private readonly safeStorage: SafeStoragePort;
  private readonly fileOperations: ProviderCredentialFileOperations;

  constructor(options: ProviderCredentialVaultOptions) {
    this.appDataDir = options.appDataDir;
    this.safeStorage = options.safeStorage;
    this.fileOperations = options.fileOperations ?? fsPromises;
  }

  has(providerId: string): boolean {
    return fs.existsSync(this.credentialPath(providerId));
  }

  async save(providerId: string, secret: string): Promise<void> {
    const credentialPath = this.credentialPath(providerId);
    await this.assertEncryptionAvailable();

    let encryptedSecret: Buffer;
    try {
      encryptedSecret = await this.safeStorage.encryptStringAsync(secret);
    } catch {
      throw new Error("Unable to encrypt provider credential");
    }

    const credentialsDir = path.dirname(credentialPath);
    let temporaryPath: string | null = null;
    try {
      await fsPromises.mkdir(credentialsDir, { recursive: true, mode: 0o700 });
      await fsPromises.chmod(credentialsDir, 0o700);

      temporaryPath = path.join(
        credentialsDir,
        `.provider-${providerId}.${randomUUID()}.tmp`
      );
      await this.fileOperations.writeFile(temporaryPath, encryptedSecret, { flag: "wx", mode: 0o600 });
      await this.fileOperations.rename(temporaryPath, credentialPath);
      temporaryPath = null;
      await fsPromises.chmod(credentialPath, 0o600);
    } catch {
      if (temporaryPath) await this.fileOperations.unlink(temporaryPath).catch(() => undefined);
      throw new Error("Unable to persist provider credential");
    }
  }

  async read(providerId: string): Promise<string | null> {
    const credentialPath = this.credentialPath(providerId);
    let encryptedSecret: Buffer;
    try {
      encryptedSecret = await fsPromises.readFile(credentialPath);
    } catch (error) {
      if (isMissingFileError(error)) return null;
      throw new Error("Unable to read provider credential");
    }

    try {
      return await this.safeStorage.decryptStringAsync(encryptedSecret);
    } catch {
      throw new Error("Unable to decrypt provider credential");
    }
  }

  remove(providerId: string): void {
    const credentialPath = this.credentialPath(providerId);
    try {
      fs.unlinkSync(credentialPath);
    } catch (error) {
      if (!isMissingFileError(error)) throw new Error("Unable to remove provider credential");
    }
  }

  private async assertEncryptionAvailable(): Promise<void> {
    try {
      if (await this.safeStorage.isAsyncEncryptionAvailable()) return;
    } catch {
      // The caller only needs to know that secure storage cannot be used.
    }
    throw new Error("Secure credential storage is unavailable");
  }

  private credentialPath(providerId: string): string {
    if (!PROVIDER_ID_PATTERN.test(providerId)) throw new Error("Invalid provider ID");
    return path.join(this.appDataDir, "credentials", `provider-${providerId}.bin`);
  }
}

function isMissingFileError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error
    && error.code === "ENOENT";
}
