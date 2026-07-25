import type { MediaAssetSummary } from "../../shared/media/types";

export function findSafeVideoForSubtitle(
  subtitle: MediaAssetSummary,
  videos: MediaAssetSummary[],
  subtitles: MediaAssetSummary[]
): MediaAssetSummary | undefined {
  const baseName = getBaseName(subtitle.fileName);
  const matchingVideos = videos.filter(
    (video) => getBaseName(video.fileName) === baseName
  );
  const matchingSubtitles = subtitles.filter(
    (candidate) => getBaseName(candidate.fileName) === baseName
  );

  if (matchingVideos.length === 1 && matchingSubtitles.length === 1) {
    return matchingVideos[0];
  }

  return videos.length === 1 && subtitles.length === 1 ? videos[0] : undefined;
}

export function findSafeSubtitleForVideo(
  video: MediaAssetSummary,
  videos: MediaAssetSummary[],
  subtitles: MediaAssetSummary[]
): MediaAssetSummary | undefined {
  const baseName = getBaseName(video.fileName);
  const matchingVideos = videos.filter(
    (candidate) => getBaseName(candidate.fileName) === baseName
  );
  const matchingSubtitles = subtitles.filter(
    (subtitle) => getBaseName(subtitle.fileName) === baseName
  );

  if (matchingVideos.length === 1 && matchingSubtitles.length === 1) {
    return matchingSubtitles[0];
  }

  return videos.length === 1 && subtitles.length === 1 ? subtitles[0] : undefined;
}

function getBaseName(fileName: string): string {
  const separator = fileName.lastIndexOf(".");
  return (separator < 0 ? fileName : fileName.slice(0, separator)).toLocaleLowerCase();
}
