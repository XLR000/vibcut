export function CutPointMarker({
  durationMs,
  outputMs,
  onSeek
}: {
  durationMs: number;
  outputMs: number;
  onSeek: (outputMs: number) => void;
}) {
  return (
    <button
      aria-label={`定位剪切点 ${(outputMs / 1_000).toFixed(1)} 秒`}
      className="cut-point-marker"
      onClick={(event) => {
        event.stopPropagation();
        onSeek(outputMs);
      }}
      style={{ left: `${durationMs > 0 ? (outputMs / durationMs) * 100 : 0}%` }}
      title="定位剪切点"
      type="button"
    />
  );
}
