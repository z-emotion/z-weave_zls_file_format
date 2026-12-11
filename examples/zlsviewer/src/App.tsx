import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { Viewport3D } from "./components/Viewport3D";
import { PatternView2D } from "./components/PatternView2D";
import { DrapingItemPanel } from "./components/DrapingItemPanel";
import { DropOverlay } from "./components/DropOverlay";
import { MenuBar } from "./components/MenuBar";
import { AboutDialog } from "./components/AboutDialog";
import { useLoadedFile } from "./state/useLoadedFile";
import packageJson from "../package.json";

const ASSET_LIBRARY_URL = "https://z-emotion.com/asset-library";

export default function App() {
  const { fileName, items, selectedItemKey, scene, error, isLoadingFile, isLoadingItem, openFile, loadItem, closeFile } = useLoadedFile();
  const isLoading = isLoadingFile || isLoadingItem;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showAbout, setShowAbout] = useState(false);

  const onFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset so picking the exact same file again still fires a change event next time.
    e.target.value = "";
    if (file) {
      void openFile(file);
    }
  };

  const openFilePicker = () => fileInputRef.current?.click();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "o") {
        e.preventDefault();
        openFilePicker();
      } else if (e.key === "F1") {
        e.preventDefault();
        setShowAbout(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <DropOverlay onFileDropped={openFile}>
      <div className="app-shell">
        <div className="title-bar">
          <MenuBar
            menus={[
              {
                label: "File",
                items: [
                  { label: "Open", onClick: openFilePicker, shortcut: "Ctrl+O" },
                  { label: "Close", onClick: closeFile, disabled: !fileName },
                ],
              },
              {
                label: "Help",
                items: [
                  { label: "Asset Library", onClick: () => window.open(ASSET_LIBRARY_URL, "_blank", "noopener,noreferrer") },
                  { label: "About", onClick: () => setShowAbout(true), shortcut: "F1" },
                ],
              },
            ]}
          />
          <span className="title-bar-filename">{fileName ?? "zlsviewer"}</span>
          <a className="title-bar-version" href="/release-notes.html" target="_blank" rel="noreferrer">
            v{packageJson.version}
          </a>
        </div>
        <div className="app-layout">
          <div className="pane pane-3d">
            <Viewport3D cloths={scene?.cloths ?? null} materials={scene?.materials ?? null} textures={scene?.textures ?? null} avatars={scene?.avatars ?? null} />
          </div>
          <div className="pane pane-2d">
            <PatternView2D pieces={scene?.patternPieces ?? null} seams={scene?.seams ?? null} avatars={scene?.avatarMeshes ?? null} />
          </div>
          <div className="pane pane-side">
            <div className="side-panel-tabs">
              <div className="side-panel-tab active">Draping item</div>
            </div>
            <DrapingItemPanel fileName={fileName} items={items} selectedItemKey={selectedItemKey} isLoadingItem={isLoadingItem} onSelect={loadItem} />
          </div>
        </div>
      </div>
      {!fileName && !isLoading ? (
        <div className="empty-state-overlay">
          <span>Drag and drop a .zls file here or</span>
          <button type="button" onClick={openFilePicker}>
            Open File…
          </button>
        </div>
      ) : null}
      <input ref={fileInputRef} type="file" accept=".zls" onChange={onFileInputChange} style={{ display: "none" }} />
      {isLoading ? (
        <div className="loading-overlay">
          <span>Loading…</span>
        </div>
      ) : null}
      {error ? <div className="error-toast">{error}</div> : null}
      {showAbout ? <AboutDialog version={packageJson.version} onClose={() => setShowAbout(false)} /> : null}
    </DropOverlay>
  );
}
