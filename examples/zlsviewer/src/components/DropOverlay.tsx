import { useCallback, useState } from "react";
import type { DragEvent, ReactNode } from "react";

interface DropOverlayProps {
  onFileDropped: (file: File) => void;
  children: ReactNode;
}

export function DropOverlay({ onFileDropped, children }: DropOverlayProps) {
  const [isDragging, setIsDragging] = useState(false);

  const onDragOver = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const onDrop = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsDragging(false);
      const file = e.dataTransfer.files[0];
      if (file && file.name.toLowerCase().endsWith(".zls")) {
        onFileDropped(file);
      }
    },
    [onFileDropped],
  );

  return (
    <div className="drop-overlay-container" onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      {children}
      {isDragging ? (
        <div className="drop-overlay">
          <span>Drop .zls file</span>
        </div>
      ) : null}
    </div>
  );
}
