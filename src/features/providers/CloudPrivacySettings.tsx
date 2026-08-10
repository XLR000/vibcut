import { ShieldCheck } from "lucide-react";
import { useProjectStore } from "../projects/projectStore";

interface CloudPrivacySettingsProps {
  hasConnectedProvider: boolean;
}

export function CloudPrivacySettings({ hasConnectedProvider }: CloudPrivacySettingsProps) {
  const project = useProjectStore((state) => state.currentProject);
  const status = useProjectStore((state) => state.status);
  const errorMessage = useProjectStore((state) => state.errorMessage);
  const setCloudAiEnabled = useProjectStore((state) => state.setCloudAiEnabled);
  const enabled = project?.settings.cloudAiEnabled ?? false;
  const disabled = !project || status === "loading";

  return (
    <section className="privacy-settings" aria-labelledby="privacy-heading">
      <header className="provider-card-heading">
        <span className="provider-title">
          <ShieldCheck aria-hidden="true" size={16} />
          <h3 id="privacy-heading">项目隐私</h3>
        </span>
      </header>
      <label className="privacy-toggle">
        <span>
          <strong>云 AI</strong>
          <small>{project ? "仅影响当前项目" : "打开项目后可设置"}</small>
        </span>
        <input
          aria-label="允许当前项目使用云 AI"
          checked={enabled}
          disabled={disabled}
          onChange={(event) => void setCloudAiEnabled(event.target.checked)}
          type="checkbox"
        />
      </label>
      <p className="privacy-disclosure">
        将发送字幕文本、时间戳、剪辑目标和 Skill 规则；不会发送视频或音频
      </p>
      {enabled && !hasConnectedProvider ? (
        <p className="provider-warning">请先连接一个 Provider，再使用云 AI。</p>
      ) : null}
      {errorMessage ? <p className="project-error" role="alert">{errorMessage}</p> : null}
    </section>
  );
}
