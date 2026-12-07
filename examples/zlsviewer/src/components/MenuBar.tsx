import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface MenuBarItem {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  shortcut?: string; // display only, e.g. "Ctrl+O" -- the actual key handling lives wherever onClick's action does
}

export interface MenuBarMenu {
  label: string;
  items: MenuBarItem[];
}

interface MenuBarProps {
  menus: MenuBarMenu[];
}

// A minimal desktop-app-style menu bar: click a top-level label to open its dropdown, click
// elsewhere or press Escape to close it. Deliberately generic over `menus` (not hardcoded to File)
// so the planned Window/Help menus are just more entries here, not a rewrite.
//
// The dropdown itself is rendered via a portal into document.body, positioned in viewport
// coordinates from the open button's own getBoundingClientRect() -- NOT as a CSS-absolute child
// nested under the button, like a first attempt at this did. That nested version rendered inside
// .title-bar, which needs its own overflow:hidden for the filename's ellipsis truncation; any
// ordinary ancestor with overflow:hidden (or a clipped/contained stacking context) clips an
// absolutely-positioned descendant right along with everything else, no matter how high its
// z-index is -- z-index only orders what's already visible, it can't un-clip something. Portaling
// out to document.body sidesteps that whole class of bug instead of chasing it ancestor by ancestor.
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
      // The dropdown lives in a portal outside rootRef's own DOM subtree, so both need checking --
      // otherwise every click inside the dropdown (including on a menu item) would register as
      // "outside" and close the menu before its own onClick ever runs.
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
