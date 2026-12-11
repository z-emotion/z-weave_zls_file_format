import { useEffect } from "react";

interface AboutDialogProps {
  version: string;
  onClose: () => void;
}

export function AboutDialog({ version, onClose }: AboutDialogProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className="about-backdrop" onClick={onClose}>
      <div className="about-dialog" onClick={(e) => e.stopPropagation()}>
        <h2>zlsviewer</h2>
        <a href="/release-notes.html" target="_blank" rel="noreferrer">
          <p className="about-version">v{version}</p>
        </a>
        <a href="https://z-emotion.com" target="_blank" rel="noreferrer">
          z-emotion
        </a>
        <button type="button" className="about-close" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
