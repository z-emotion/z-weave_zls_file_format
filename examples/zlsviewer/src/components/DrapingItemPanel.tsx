import { useEffect, useMemo } from "react";
import type { ZlsDrapingItemInfo } from "../format/drapingItem";
import { zlsDrapingItemThumbnailUrl } from "../format/drapingItem";
import { zlsUuidKey } from "../format/uuid";
import type { ZlsUuid } from "../format/uuid";

interface DrapingItemPanelProps {
  fileName: string | null;
  items: ZlsDrapingItemInfo[];
  selectedItemKey: string | null;
  isLoadingItem: boolean;
  onSelect: (uuid: ZlsUuid) => void;
}

function DrapingItemCard({ item, isSelected, onSelect }: { item: ZlsDrapingItemInfo; isSelected: boolean; onSelect: () => void }) {
  const thumbnailUrl = useMemo(() => zlsDrapingItemThumbnailUrl(item.header), [item.header]);

  useEffect(() => {
    return () => {
      if (thumbnailUrl) {
        URL.revokeObjectURL(thumbnailUrl);
      }
    };
  }, [thumbnailUrl]);

  const date = item.header.dateTimeUnixMs > 0 ? new Date(item.header.dateTimeUnixMs) : null;

  return (
    <button className={`draping-item-card${isSelected ? " selected" : ""}`} onClick={onSelect}>
      <div className="draping-item-thumb">{thumbnailUrl ? <img src={thumbnailUrl} alt={item.header.name} /> : <div className="draping-item-thumb-placeholder" />}</div>
      <div className="draping-item-info">
        <div className="draping-item-name">
          {item.header.name || "(unnamed)"}
          {item.isActive ? <span className="draping-item-active-badge">active</span> : null}
        </div>
        {date ? (
          <div className="draping-item-date">
            {date.toLocaleTimeString()} &nbsp; {date.toLocaleDateString()}
          </div>
        ) : null}
      </div>
    </button>
  );
}

export function DrapingItemPanel({ fileName, items, selectedItemKey, isLoadingItem, onSelect }: DrapingItemPanelProps) {
  if (!fileName) {
    return (
      <div className="side-panel-empty">
        <span>Drop a .zls file to begin</span>
      </div>
    );
  }

  return (
    <div className="draping-item-list">
      {items.map((item) => (
        <DrapingItemCard key={zlsUuidKey(item.uuid)} item={item} isSelected={zlsUuidKey(item.uuid) === selectedItemKey} onSelect={() => onSelect(item.uuid)} />
      ))}
      {isLoadingItem ? <div className="draping-item-loading">Loading…</div> : null}
    </div>
  );
}
