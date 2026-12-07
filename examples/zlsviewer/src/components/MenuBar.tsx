import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface MenuBarItem {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  shortcut?: string; // display only
}

export interface MenuBarMenu {
  label: string;
  items: MenuBarItem[];
}

interface MenuBarProps {
  menus: MenuBarMenu[];
}

// The dropdown is portaled to document.body so no ancestor's overflow can clip it.
export function MenuBar({ menus }: MenuBarProps) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [dropdownPos, setDropdownPos] = useState<{ left: number; top: number } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (openIndex === null) {
      return;
    }

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      // The portaled dropdown is outside rootRef.
      if (rootRef.current?.contains(target) || dropdownRef.current?.contains(target)) {
        return;
      }
      setOpenIndex(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenIndex(null);
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openIndex]);

  const openMenu = openIndex !== null ? menus[openIndex] : null;

  return (
    <div className="menu-bar" ref={rootRef}>
      {menus.map((menu, i) => (
        <div key={menu.label} className="menu">
          <button
            type="button"
            className="menu-button"
            onClick={(e) => {
              if (openIndex === i) {
                setOpenIndex(null);
                return;
              }
              const rect = e.currentTarget.getBoundingClientRect();
              setDropdownPos({ left: rect.left, top: rect.bottom });
              setOpenIndex(i);
            }}
          >
            {menu.label}
          </button>
        </div>
      ))}
      {openMenu && dropdownPos
        ? createPortal(
            <div className="menu-dropdown" ref={dropdownRef} style={{ left: dropdownPos.left, top: dropdownPos.top }}>
              {openMenu.items.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  className="menu-item"
                  disabled={item.disabled}
                  onClick={() => {
                    setOpenIndex(null);
                    item.onClick();
                  }}
                >
                  <span className="menu-item-label">{item.label}</span>
                  {item.shortcut ? <span className="menu-item-shortcut">{item.shortcut}</span> : null}
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
