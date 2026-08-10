import { vi } from "vitest";
import { useMediaStore } from "../import/mediaStore";
import { useMediaTaskStore } from "../media-tasks/mediaTaskStore";
import { useProjectStore } from "../projects/projectStore";
import { useProviderStore } from "../providers/providerStore";
import { useSkillStore } from "../skills/skillStore";
import { useTimelineStore } from "../timeline/timelineStore";
import { createTask } from "./workbenchTestFixtures";

export function setupWorkbenchTest() {
  useProjectStore.setState({
    currentProject: null,
    draftTargetAspectRatio: "16:9",
    recentProjects: [],
    status: "idle",
    errorMessage: null
  });
  useMediaStore.setState({ assets: [], status: "idle", errorMessage: null });
  useMediaTaskStore.setState({
    tasks: [],
    projectId: null,
    status: "idle",
    errorMessage: null
  });
  useTimelineStore.setState({
    currentTime: 0,
    duration: 0,
    isPlaying: false,
    playbackRequestId: 0,
    togglePlaybackRequestId: 0,
    playbackStartTime: null,
    playbackEndTime: null,
    zoom: 1
  });
  useProviderStore.setState({ providers: [], status: "idle", errorMessage: null });
  useSkillStore.setState({ skills: [], selected: null, status: "idle", errorMessage: null });

  window.vibcut = {
    getAppStatus: vi.fn(),
    projects: {
      create: vi.fn(),
      open: vi.fn(),
      listRecent: vi.fn().mockResolvedValue([]),
      removeRecent: vi.fn(),
      delete: vi.fn(),
      updateSettings: vi.fn()
    },
    media: {
      selectImportFiles: vi.fn().mockResolvedValue({ filePaths: [] }),
      importFiles: vi.fn().mockResolvedValue([]),
      listProjectAssets: vi.fn().mockResolvedValue([]),
      removeAsset: vi.fn().mockResolvedValue(undefined)
    },
    mediaTasks: {
      start: vi.fn(({ projectId, assetId }) =>
        Promise.resolve(createTask("task-1", projectId, assetId))
      ),
      cancel: vi.fn(),
      list: vi.fn().mockResolvedValue([]),
      onUpdated: vi.fn().mockReturnValue(() => undefined)
    },
    transcripts: {
      get: vi.fn().mockResolvedValue(null),
      createFromSubtitle: vi.fn(),
      updateSegment: vi.fn(),
      start: vi.fn(),
      cancel: vi.fn(),
      listTasks: vi.fn().mockResolvedValue([]),
      onTaskUpdated: vi.fn().mockReturnValue(() => undefined)
    },
    providers: {
      list: vi.fn().mockResolvedValue([]),
      configure: vi.fn(),
      testConnection: vi.fn(),
      clearCredential: vi.fn(),
      refreshStatuses: vi.fn().mockResolvedValue([])
    },
    skills: {
      list: vi.fn().mockResolvedValue([]),
      import: vi.fn().mockResolvedValue(null),
      getDetail: vi.fn(),
      update: vi.fn(),
      uninstall: vi.fn()
    }
  };
  vi.spyOn(window, "confirm").mockReturnValue(true);
}
