import { Upload } from "lucide-react";
import { useMediaStore } from "./mediaStore";

export function ImportDropzone() {
  const { assets, errorMessage, importFilePaths, selectAndImportFiles, status } = useMediaStore();

  return (
    <section
      className="import-card"
      aria-label="素材导入"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        const filePaths = Array.from(event.dataTransfer.files)
          .map((file) => (file as File & { path?: string }).path)
          .filter((filePath): filePath is string => Boolean(filePath));

        if (filePaths.length > 0) {
          void importFilePaths(filePaths);
        }
      }}
    >
      <div className="import-icon">
        <Upload aria-hidden="true" size={22} />
      </div>
      <div>
        <h2>导入口播素材</h2>
        <p>MP4 / MOV / SRT / VTT；时长校验将在媒体分析阶段执行</p>
        {assets.length > 0 ? <p>{assets.length} 个素材已复制到项目目录</p> : null}
        {errorMessage ? <p className="project-error">{errorMessage}</p> : null}
      </div>
      <button
        className="secondary-button"
        disabled={status === "selecting" || status === "importing"}
        onClick={() => void selectAndImportFiles()}
        type="button"
      >
        {status === "importing" ? "导入中" : "选择文件"}
      </button>
    </section>
  );
}
