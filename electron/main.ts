import { app, BrowserWindow, ipcMain } from "electron";
import path from "node:path";
import { IPC_CHANNELS } from "../src/shared/ipc/channels";
import { registerProjectHandlers } from "./ipc/projectHandlers";
import { ProjectService } from "./services/projectService";

const isDev = !app.isPackaged;

let mainWindow: BrowserWindow | null = null;
let projectService: ProjectService | null = null;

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
  projectService = new ProjectService({ appDataDir: app.getPath("userData") });
  registerProjectHandlers(projectService);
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
  projectService?.close();
});
