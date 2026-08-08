import { BrowserWindow, dialog, ipcMain, type OpenDialogOptions } from "electron";
import { z } from "zod";
import { IPC_CHANNELS } from "../../src/shared/ipc/channels";
import type { SkillPackageService } from "../services/skills/skillPackageService";
import { assertTrustedSender } from "./trustedSender";

const importSchema = z.object({ sourceType: z.enum(["directory", "archive"]) });
const updateSchema = z.object({ skillId: z.string().min(1), enabled: z.boolean() });
const idSchema = z.string().min(1);

export function registerSkillHandlers(skills: SkillPackageService): void {
  ipcMain.handle(IPC_CHANNELS.SKILL_LIST, (event) => {
    assertTrustedSender(event);
    return skills.list();
  });
  ipcMain.handle(IPC_CHANNELS.SKILL_IMPORT, async (event, input: unknown) => {
    assertTrustedSender(event);
    const { sourceType } = importSchema.parse(input);
    const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    const options: OpenDialogOptions = sourceType === "directory"
      ? { title: "选择 Skill 文件夹", properties: ["openDirectory"] }
      : { title: "选择 Skill 压缩包", properties: ["openFile"], filters: [{ name: "Skill ZIP", extensions: ["zip"] }] };
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    const sourcePath = result.canceled ? undefined : result.filePaths[0];
    return sourcePath ? skills.import(sourcePath, sourceType) : null;
  });
  ipcMain.handle(IPC_CHANNELS.SKILL_DETAIL, (event, skillId: unknown) => {
    assertTrustedSender(event);
    return skills.getDetail(idSchema.parse(skillId));
  });
  ipcMain.handle(IPC_CHANNELS.SKILL_UPDATE, (event, input: unknown) => {
    assertTrustedSender(event);
    const parsed = updateSchema.parse(input);
    return skills.setEnabled(parsed.skillId, parsed.enabled);
  });
  ipcMain.handle(IPC_CHANNELS.SKILL_UNINSTALL, (event, skillId: unknown) => {
    assertTrustedSender(event);
    skills.uninstall(idSchema.parse(skillId));
  });
}
