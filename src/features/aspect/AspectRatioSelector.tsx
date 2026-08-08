import type { AspectRatio } from "../../shared/aspect/types";
import { useMediaStore } from "../import/mediaStore";
import { useProjectStore } from "../projects/projectStore";
import { useCropSettingsStore } from "./cropSettingsStore";

const ASPECT_RATIOS: AspectRatio[] = ["16:9", "9:16", "1:1"];

export function AspectRatioSelector() {
  const project = useProjectStore((state) => state.currentProject);
  const video = useMediaStore((state) => state.assets.find((asset) => asset.fileType === "video"));
  const settings = useCropSettingsStore((state) => state.settings);
  const update = useCropSettingsStore((state) => state.update);
  const status = useCropSettingsStore((state) => state.status);
  const errorMessage = useCropSettingsStore((state) => state.errorMessage);
  const draftRatio = useProjectStore((state) => state.draftTargetAspectRatio);
  const setDraftRatio = useProjectStore((state) => state.setTargetAspectRatio);
  const selected = settings?.aspectRatio ?? project?.settings.targetAspectRatio ?? draftRatio;
  const disabled = Boolean(video && !settings) || status === "loading";

  return (
    <section className="aspect-ratio-selector" aria-label="画面比例">
      <div className="presentation-section-heading">
        <h2>画面比例</h2>
        <span>{video ? "自动居中裁切" : "项目默认值"}</span>
      </div>
      <div className="aspect-ratio-options">
        {ASPECT_RATIOS.map((aspectRatio) => (
          <button
            aria-pressed={aspectRatio === selected}
            className={aspectRatio === selected ? "aspect-ratio is-active" : "aspect-ratio"}
            disabled={disabled}
            key={aspectRatio}
            onClick={() => {
              setDraftRatio(aspectRatio);
              if (settings) void update({ aspectRatio });
            }}
            type="button"
          >
            {aspectRatio}
          </button>
        ))}
      </div>
      {settings ? <CropPositionControls /> : null}
      {errorMessage ? <p className="project-error">{errorMessage}</p> : null}
    </section>
  );
}

function CropPositionControls() {
  const settings = useCropSettingsStore((state) => state.settings)!;
  const update = useCropSettingsStore((state) => state.update);
  return (
    <div className="crop-position-controls" aria-label="主体位置">
      <label>
        <span>水平位置</span>
        <input
          aria-label="主体水平位置"
          max="1"
          min="0"
          onChange={(event) => void update({ cropX: Number(event.currentTarget.value) })}
          step="0.01"
          type="range"
          value={settings.cropX}
        />
      </label>
      <label>
        <span>垂直位置</span>
        <input
          aria-label="主体垂直位置"
          max="1"
          min="0"
          onChange={(event) => void update({ cropY: Number(event.currentTarget.value) })}
          step="0.01"
          type="range"
          value={settings.cropY}
        />
      </label>
      <label>
        <span>画面缩放</span>
        <input
          aria-label="画面缩放"
          max="3"
          min="1"
          onChange={(event) => void update({ cropScale: Number(event.currentTarget.value) })}
          step="0.01"
          type="range"
          value={settings.cropScale}
        />
      </label>
    </div>
  );
}
