import { useProjectStore } from "./projectStore";
import type { ProjectSettings } from "../../shared/projects/types";

const aspectRatios: ProjectSettings["targetAspectRatio"][] = ["16:9", "9:16", "1:1"];

export function AspectRatioSelector() {
  const targetAspectRatio =
    useProjectStore(
      (state) => state.currentProject?.settings.targetAspectRatio ?? state.draftTargetAspectRatio
    );
  const setTargetAspectRatio = useProjectStore((state) => state.setTargetAspectRatio);

  return (
    <section className="aspect-ratio-selector" aria-label="画面比例">
      <h2>画面比例</h2>
      <div className="aspect-ratio-options">
        {aspectRatios.map((aspectRatio) => (
          <button
            className={aspectRatio === targetAspectRatio ? "aspect-ratio is-active" : "aspect-ratio"}
            key={aspectRatio}
            onClick={() => setTargetAspectRatio(aspectRatio)}
            type="button"
          >
            {aspectRatio}
          </button>
        ))}
      </div>
    </section>
  );
}
