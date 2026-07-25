export function createProject(id: string, name: string) {
  return {
    id,
    name,
    projectPath: `/tmp/${id}`,
    settings: { targetAspectRatio: "16:9" as const, cloudAiEnabled: true },
    createdAt: 1,
    updatedAt: 1
  };
}

export function createAsset(id: string, projectId: string, fileName: string) {
  return {
    id,
    projectId,
    sourcePath: `/tmp/${fileName}`,
    workingCopyPath: `/tmp/${projectId}/media/${id}.mp4`,
    fileName,
    fileType: "video" as const,
    mimeType: "video/mp4",
    sizeBytes: 10,
    durationMs: null,
    width: 1920,
    height: 1080,
    createdAt: 1
  };
}

export function createTask(id: string, projectId: string, assetId: string) {
  return {
    id,
    projectId,
    assetId,
    type: "prepare-preview" as const,
    status: "queued" as const,
    progress: 0,
    message: "等待处理",
    errorMessage: null,
    previewUrl: null,
    createdAt: 1,
    updatedAt: 1
  };
}
