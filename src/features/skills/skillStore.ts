import { create } from "zustand";
import type {
  InstalledSkillSummary,
  SkillDetail,
  SkillSourceType
} from "../../shared/skills/types";

interface SkillState {
  skills: InstalledSkillSummary[];
  selected: SkillDetail | null;
  status: "idle" | "loading" | "importing" | "ready" | "error";
  errorMessage: string | null;
  load: () => Promise<void>;
  importSource: (sourceType: SkillSourceType) => Promise<void>;
  select: (skillId: string | null) => Promise<void>;
  setEnabled: (skillId: string, enabled: boolean) => Promise<void>;
  uninstall: (skillId: string) => Promise<void>;
}

export const useSkillStore = create<SkillState>((set, get) => ({
  skills: [],
  selected: null,
  status: "idle",
  errorMessage: null,

  async load() {
    const api = window.vibcut?.skills;
    if (!api) return set({ status: "error", errorMessage: "Skill 服务未连接" });
    set({ status: "loading", errorMessage: null });
    try {
      const skills = await api.list();
      set((state) => ({
        skills,
        selected: state.selected && skills.some((skill) => skill.id === state.selected?.id)
          ? state.selected
          : null,
        status: "ready",
        errorMessage: null
      }));
    } catch (error) {
      set({ status: "error", errorMessage: message(error) });
    }
  },

  async importSource(sourceType) {
    const api = window.vibcut?.skills;
    if (!api) return set({ status: "error", errorMessage: "Skill 服务未连接" });
    set({ status: "importing", errorMessage: null });
    try {
      const installed = await api.import({ sourceType });
      if (!installed) return set({ status: "ready" });
      const detail = await api.getDetail(installed.id);
      const skills = await api.list();
      set({ skills, selected: detail, status: "ready", errorMessage: null });
    } catch (error) {
      set({ status: "error", errorMessage: message(error) });
    }
  },

  async select(skillId) {
    if (!skillId) return set({ selected: null, errorMessage: null });
    const api = window.vibcut?.skills;
    if (!api) return;
    try {
      set({ status: "loading", errorMessage: null });
      const selected = await api.getDetail(skillId);
      set({ selected, status: "ready", errorMessage: null });
    } catch (error) {
      set({ status: "error", errorMessage: message(error) });
    }
  },

  async setEnabled(skillId, enabled) {
    const api = window.vibcut?.skills;
    if (!api) return;
    try {
      const updated = await api.update({ skillId, enabled });
      set((state) => ({
        skills: state.skills.map((skill) => skill.id === skillId ? updated : skill),
        selected: state.selected?.id === skillId ? { ...state.selected, ...updated } : state.selected,
        errorMessage: null
      }));
    } catch (error) {
      set({ errorMessage: message(error), status: "error" });
    }
  },

  async uninstall(skillId) {
    const api = window.vibcut?.skills;
    if (!api) return;
    try {
      await api.uninstall(skillId);
      set((state) => ({
        skills: state.skills.filter((skill) => skill.id !== skillId),
        selected: state.selected?.id === skillId ? null : state.selected,
        errorMessage: null,
        status: "ready"
      }));
    } catch (error) {
      set({ errorMessage: message(error), status: "error" });
    }
  }
}));

function message(error: unknown): string {
  return error instanceof Error ? error.message : "Skill 操作失败";
}
