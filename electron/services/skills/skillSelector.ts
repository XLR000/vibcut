import type {
  SkillBlockedAction,
  SkillFileAccess,
  SkillPermission,
  SkillTriggerType
} from "../../../src/shared/skills/types";
import type { SkillPackageService } from "./skillPackageService";

export interface SelectedSkill {
  packageId: string | null;
  name: string;
  content: string;
  triggerType: SkillTriggerType;
  hasScripts: boolean;
  permissions: SkillPermission[];
  fileAccesses: SkillFileAccess[];
  blockedActions: SkillBlockedAction[];
}

export class SkillSelector {
  constructor(private readonly packages: SkillPackageService) {}

  select(instruction: string, explicitSkillId?: string): SelectedSkill {
    const skills = this.packages.listSelectable();
    if (explicitSkillId) {
      const selected = skills.find((skill) => skill.id === explicitSkillId);
      if (!selected) throw new Error("指定的 Skill 不存在、已禁用或已卸载");
      return fromInstalled(selected, "explicit");
    }
    const ranked = skills.map((skill) => ({ skill, score: matchScore(instruction, skill.name, skill.description) }))
      .filter((entry) => entry.score >= 3)
      .sort((left, right) => right.score - left.score || left.skill.name.localeCompare(right.skill.name));
    return ranked[0] ? fromInstalled(ranked[0].skill, "automatic") : builtinSelection();
  }
}

function fromInstalled(
  skill: ReturnType<SkillPackageService["getDetail"]>,
  triggerType: Extract<SkillTriggerType, "explicit" | "automatic">
): SelectedSkill {
  return {
    packageId: skill.id,
    name: skill.name,
    content: skill.content,
    triggerType,
    hasScripts: skill.hasScripts,
    permissions: skill.permissions,
    fileAccesses: skill.fileAccesses,
    blockedActions: skill.blockedActions
  };
}

function builtinSelection(): SelectedSkill {
  return {
    packageId: null,
    name: "内置口播粗剪",
    content: "",
    triggerType: "builtin",
    hasScripts: false,
    permissions: [],
    fileAccesses: [],
    blockedActions: []
  };
}

function matchScore(instruction: string, name: string, description: string): number {
  const target = normalize(instruction);
  const normalizedName = normalize(name);
  if (normalizedName && target.includes(normalizedName)) return 100;
  let score = 0;
  for (const token of tokens(name, description)) {
    if (target.includes(token)) score += Math.min(token.length, 8);
  }
  return score;
}

function tokens(name: string, description: string): string[] {
  const words = `${name} ${description}`.toLowerCase().split(/[\s,，。:：;；/|()[\]{}]+/u)
    .map((word) => word.trim()).filter((word) => word.length >= 3 && word.length <= 24);
  const chinese = [...name.matchAll(/[\u3400-\u9fff]{3,}/gu)].flatMap(([word]) => {
    const units = [...word];
    const values: string[] = [];
    for (let length = 3; length <= Math.min(6, units.length); length += 1) {
      for (let index = 0; index <= units.length - length; index += 1) {
        values.push(units.slice(index, index + length).join(""));
      }
    }
    return values;
  });
  return [...new Set([...words, ...chinese].map(normalize))];
}

function normalize(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
}
