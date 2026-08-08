export function SafeFrameOverlay() {
  return (
    <div aria-hidden="true" className="safe-frame-overlay">
      <span className="safe-frame-line is-horizontal first" />
      <span className="safe-frame-line is-horizontal second" />
      <span className="safe-frame-line is-vertical first" />
      <span className="safe-frame-line is-vertical second" />
      <span className="safe-title-area" />
    </div>
  );
}
