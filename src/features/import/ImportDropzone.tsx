import { Trash2, Upload } from "lucide-react";
import { useMediaStore } from "./mediaStore";

export function ImportDropzone() {
  const { assets, errorMessage, importFilePaths, removeAsset, selectAndImportFiles, status } =
    useMediaStore();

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
        <p>MP4 / MOV / SRT / VTT；单项目视频总时长不超过 30 分钟</p>
        {assets.length > 0 ? <p>{assets.length} 个素材已复制到项目目录</p> : null}
        {errorMessage ? <p className="project-error">{errorMessage}</p> : null}
      </div>
      <button
        className="secondary-button"
        disabled={
          status === "loading" ||
          status === "selecting" ||
          status === "importing" ||
          status === "removing"
        }
        onClick={() => void selectAndImportFiles()}
        type="button"
      >
        {status === "loading" ? "加载中" : status === "importing" ? "导入中" : "选择文件"}
      </button>
      {assets.length > 0 ? (
        <ul className="imported-assets" aria-label="已导入素材">
          {assets.map((asset) => (
            <li key={asset.id}>
              <span title={asset.fileName}>{asset.fileName}</span>
              <button
                aria-label={`从项目移除 ${asset.fileName}`}
                className="remove-asset-button"
                disabled={
                  status === "loading" || status === "importing" || status === "removing"
                }
                onClick={() => void removeAsset(asset.id)}
                title="从项目移除素材"
                type="button"
              >
                <Trash2 aria-hidden="true" size={15} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
