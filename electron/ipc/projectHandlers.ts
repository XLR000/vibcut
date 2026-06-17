import { ipcMain } from "electron";
import { z } from "zod";
import { IPC_CHANNELS } from "../../src/shared/ipc/channels";
import { ProjectService } from "../services/projectService";

const createProjectSchema = z
  .object({
    name: z.string().max(80).optional(),
    settings: z
      .object({
        targetAspectRatio: z.enum(["16:9", "9:16", "1:1"]).optional(),
        cloudAiEnabled: z.boolean().optional()
      })
      .optional()
  })
  .optional();

const projectIdSchema = z.string().min(1);

const deleteProjectSchema = z.object({
  projectId: z.string().min(1),
  deleteFiles: z.boolean()
});

export function registerProjectHandlers(projectService: ProjectService): void {
  ipcMain.handle(IPC_CHANNELS.PROJECT_CREATE, (_event, input: unknown) =>
    projectService.createProject(createProjectSchema.parse(input))
  );

  ipcMain.handle(IPC_CHANNELS.PROJECT_OPEN, (_event, projectId: unknown) =>
    projectService.openProject(projectIdSchema.parse(projectId))
  );

  ipcMain.handle(IPC_CHANNELS.PROJECT_LIST_RECENT, () => projectService.listRecentProjects());

  ipcMain.handle(IPC_CHANNELS.PROJECT_REMOVE_RECENT, (_event, projectId: unknown) => {
    projectService.removeRecentProject(projectIdSchema.parse(projectId));
  });

  ipcMain.handle(IPC_CHANNELS.PROJECT_DELETE, (_event, input: unknown) => {
    projectService.deleteProject(deleteProjectSchema.parse(input));
  });
}
