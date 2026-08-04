import { Redo2, Undo2 } from "lucide-react";

export function UndoRedoControls({
  canRedo,
  canUndo,
  disabled,
  onRedo,
  onUndo
}: {
  canRedo: boolean;
  canUndo: boolean;
  disabled: boolean;
  onRedo: () => void;
  onUndo: () => void;
}) {
  return (
    <>
      <button className="icon-button" disabled={disabled || !canUndo} onClick={onUndo} title="撤销" type="button">
        <Undo2 aria-hidden="true" size={17} />
        <span className="sr-only">撤销</span>
      </button>
      <button className="icon-button" disabled={disabled || !canRedo} onClick={onRedo} title="重做" type="button">
        <Redo2 aria-hidden="true" size={17} />
        <span className="sr-only">重做</span>
      </button>
    </>
  );
}
