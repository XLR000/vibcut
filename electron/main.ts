import { app, BrowserWindow, ipcMain, net, protocol, safeStorage } from "electron";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { IPC_CHANNELS } from "../src/shared/ipc/channels";
import { createAppDatabase, type AppDatabase } from "./db/client";
import { registerMediaHandlers } from "./ipc/mediaHandlers";
import { registerAgentHandlers } from "./ipc/agentHandlers";
import { registerMediaTaskHandlers } from "./ipc/mediaTaskHandlers";
import { registerProjectHandlers } from "./ipc/projectHandlers";
import { registerPresentationHandlers } from "./ipc/presentationHandlers";
import { registerProviderHandlers } from "./ipc/providerHandlers";
import { registerTranscriptionHandlers } from "./ipc/transcriptionHandlers";
import { registerTimelineHandlers } from "./ipc/timelineHandlers";
import { registerSkillHandlers } from "./ipc/skillHandlers";
import { registerExportHandlers } from "./ipc/exportHandlers";
import { FfmpegService } from "./services/ffmpegService";
import { MediaImportService } from "./services/mediaImportService";
import { MediaTaskQueue } from "./services/mediaTaskQueue";
import { MediaTaskService } from "./services/mediaTaskService";
import { ProjectService } from "./services/projectService";
import { ProviderConfigService } from "./services/providerConfigService";
import { ProviderCredentialVault } from "./security/providerCredentialVault";
import { TranscriptService } from "./services/transcriptService";
import { AgentRuntime } from "./services/agent/agentRuntime";
import { AgentRunService } from "./services/agent/agentRunService";
import { createProviderAdapters } from "./services/agent/providerAdapters";
import { SuggestionService } from "./services/suggestionService";
import { LocalWhisperProvider } from "./services/transcription/localWhisperProvider";
import { TransformersWhisperProvider } from "./services/transcription/transformersWhisperProvider";
import { TranscriptionService } from "./services/transcription/transcriptionService";
import { TranscriptionTaskQueue } from "./services/transcription/transcriptionTaskQueue";
import { TimelineService } from "./services/timelineService";
import { WorkflowCoordinator } from "./services/workflowCoordinator";
import { SubtitleTrackService } from "./services/subtitleTrackService";
import { CropSettingsService } from "./services/cropSettingsService";
import { SkillPackageService } from "./services/skills/skillPackageService";
import { SkillExecutionService } from "./services/skills/skillExecutionService";
import { SkillSelector } from "./services/skills/skillSelector";
import { SkillPermissionService } from "./services/skills/skillPermissionService";
import { createSkillScriptRunner } from "./services/skills/skillScriptRunner";
import { ExportJobRepository } from "./services/export/exportJobRepository";
import { FfmpegExportRenderer } from "./services/export/exportRenderer";
import { ExportService } from "./services/export/exportService";

const isDev = !app.isPackaged;

protocol.registerSchemesAsPrivileged([
  {
    scheme: "vibcut-media",
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
  }
]);

let mainWindow: BrowserWindow | null = null;
let projectService: ProjectService | null = null;
let database: AppDatabase | null = null;
let workflowCoordinator: WorkflowCoordinator | null = null;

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
    backgroundColor: "#f3f5f7",
    titleBarStyle: "hiddenInset",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  if (isDev) {
    const devServerUrl = process.env.VIBCUT_DEV_SERVER_URL ?? "http://127.0.0.1:5173";
    try {
      await mainWindow.loadURL(devServerUrl);
    } catch (error) {
      console.warn("Initial renderer load failed, retrying once.", error);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await mainWindow.loadURL(devServerUrl);
    }
    if (process.env.VIBCUT_OPEN_DEVTOOLS === "1") {
      mainWindow.webContents.openDevTools({ mode: "detach" });
    }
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
  const ffmpegService = new FfmpegService();
  const mediaImportService = new MediaImportService({
    database,
    projectService,
    probeMedia: (filePath) => ffmpegService.probe(filePath)
  });
  const mediaTaskQueue = new MediaTaskQueue(database);
  const mediaTaskService = new MediaTaskService(
    mediaTaskQueue,
    ffmpegService,
    mediaImportService,
    projectService
  );
  const providerCredentialVault = new ProviderCredentialVault({
    appDataDir,
    safeStorage: {
      isAsyncEncryptionAvailable: () => safeStorage.isAsyncEncryptionAvailable(),
      encryptStringAsync: (plaintext) => safeStorage.encryptStringAsync(plaintext),
      decryptStringAsync: async (ciphertext) => (await safeStorage.decryptStringAsync(ciphertext)).result
    }
  });
  const providerConfigService = new ProviderConfigService({
    database,
    credentialVault: providerCredentialVault
  });
  const transcriptService = new TranscriptService(database);
  const subtitleTrackService = new SubtitleTrackService(database);
  const cropSettingsService = new CropSettingsService(database);
  const timelineService = new TimelineService(
    database,
    transcriptService,
    undefined,
    undefined,
    undefined,
    subtitleTrackService
  );
  const exportService = new ExportService({
    repository: new ExportJobRepository(database),
    timelineService,
    mediaImportService,
    cropSettingsService,
    renderer: new FfmpegExportRenderer()
  });
  const suggestionService = new SuggestionService(database);
  const skillPackageService = new SkillPackageService(database, appDataDir);
  const skillPermissionService = new SkillPermissionService(database);
  const skillExecutionService = new SkillExecutionService({
    database,
    runner: createSkillScriptRunner()
  });
  const agentRunService = new AgentRunService({
    database,
    projectService,
    transcriptService,
    suggestionService,
    providerConfigService,
    runtime: new AgentRuntime(createProviderAdapters({
      resolveCredential: (providerId) => providerCredentialVault.read(providerId)
    })),
    skillSelector: new SkillSelector(skillPackageService),
    skillPermissions: skillPermissionService,
    skillExecution: skillExecutionService
  });
  const transcriptionTaskQueue = new TranscriptionTaskQueue(database);
  const whisperRuntimeDir = path.join(appDataDir, "whisper");
  const transcriptionService = new TranscriptionService(
    transcriptionTaskQueue,
    ffmpegService,
    mediaImportService,
    projectService,
    transcriptService,
    [
      new LocalWhisperProvider({
        executablePath:
          process.env.VIBCUT_WHISPER_CLI ?? path.join(whisperRuntimeDir, "whisper-cli"),
        modelPath:
          process.env.VIBCUT_WHISPER_MODEL ?? path.join(whisperRuntimeDir, "ggml-tiny.bin"),
        fallback: new TransformersWhisperProvider({
          workerPath: path.join(__dirname, "workers", "transformersWhisperWorker.cjs"),
          cacheDir: path.join(whisperRuntimeDir, "transformers-cache")
        })
      })
    ]
  );
  workflowCoordinator = new WorkflowCoordinator({
    transcripts: transcriptService,
    agentRuns: agentRunService,
    subtitleTracks: subtitleTrackService,
    onError: (error) => console.warn("Workflow coordination failed.", error)
  });
  workflowCoordinator.start();

  registerProjectHandlers(projectService);
  registerMediaHandlers(mediaImportService);
  registerMediaTaskHandlers(mediaTaskService, mediaTaskQueue);
  registerProviderHandlers(providerConfigService);
  registerAgentHandlers(agentRunService, suggestionService);
  registerTimelineHandlers(timelineService);
  registerPresentationHandlers(subtitleTrackService, cropSettingsService);
  registerSkillHandlers(skillPackageService);
  registerExportHandlers(exportService);
  registerTranscriptionHandlers(
    transcriptService,
    transcriptionService,
    transcriptionTaskQueue
  );
  protocol.handle("vibcut-media", (request) => {
    const url = new URL(request.url);
    const assetId = decodeURIComponent(url.pathname.slice(1));
    const filePath =
      url.hostname === "asset"
        ? mediaImportService.getAssetById(assetId)?.workingCopyPath
        : url.hostname === "preview"
          ? mediaTaskQueue.getPreviewPathForAsset(assetId)
          : null;
    if (!filePath) {
      return new Response("Media not found", { status: 404 });
    }
    return net.fetch(pathToFileURL(filePath).toString(), {
      headers: request.headers
    });
  });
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
  workflowCoordinator?.stop();
  database?.sqlite.close();
});
