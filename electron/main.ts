import { app, BrowserWindow, ipcMain } from "electron";
import path from "node:path";
import { IPC_CHANNELS } from "../src/shared/ipc/channels";
import { createAppDatabase, type AppDatabase } from "./db/client";
import { registerMediaHandlers } from "./ipc/mediaHandlers";
import { registerProjectHandlers } from "./ipc/projectHandlers";
import { registerProviderHandlers } from "./ipc/providerHandlers";
import { MediaImportService } from "./services/mediaImportService";
import { ProjectService } from "./services/projectService";
import { ProviderConfigService } from "./services/providerConfigService";

const isDev = !app.isPackaged;

let mainWindow: BrowserWindow | null = null;
let projectService: ProjectService | null = null;
let database: AppDatabase | null = null;

if (process.env.VIBCUT_USER_DATA_DIR) {
  app.setPath("userData", path.resolve(process.env.VIBCUT_USER_DATA_DIR));
}

async function createMainWindow(): Promise<void> {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1180,
    minHeight: 760,
    title: "VibCut",
    backgroundColor: "#111111",
    titleBarStyle: "hiddenInset",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  if (isDev) {
    await mainWindow.loadURL(process.env.VIBCUT_DEV_SERVER_URL ?? "http://127.0.0.1:5173");
    mainWindow.webContents.openDevTools({ mode: "detach" });
    return;
  }

  await mainWindow.loadFile(path.join(__dirname, "../dist/index.html"));
}

ipcMain.handle(IPC_CHANNELS.APP_STATUS, () => ({
  name: "VibCut",
  version: app.getVersion(),
  platform: process.platform
}));

app.whenReady().then(async () => {
  const appDataDir = app.getPath("userData");
  database = createAppDatabase(path.join(appDataDir, "vibcut.sqlite"));
  projectService = new ProjectService({ appDataDir, database });
  const mediaImportService = new MediaImportService({ database, projectService });
  const providerConfigService = new ProviderConfigService({ database });

  registerProjectHandlers(projectService);
  registerMediaHandlers(mediaImportService);
  registerProviderHandlers(providerConfigService);
  await createMainWindow();

  app.on("activate", async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      await createMainWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("before-quit", () => {
  database?.sqlite.close();
});
