"use client"

import * as React from "react"
import Image from "next/image"
import { isTauri } from "@tauri-apps/api/core"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { CopyIcon, MinusIcon, SquareIcon, XIcon } from "@phosphor-icons/react"

import { cn } from "@/lib/utils"

/**
 * Custom frameless window titlebar for Tauri v2 with app logo, drag region,
 * and Phosphor-icon window control buttons.
 */
export function Titlebar() {
  const [isMaximized, setIsMaximized] = React.useState(false)

  React.useEffect(() => {
    if (!isTauri()) {
      return
    }

    const appWindow = getCurrentWindow()
    let active = true
    let unlistenResize: (() => void) | undefined

    const syncMaximizedState = async () => {
      try {
        const maximized = await appWindow.isMaximized()
        if (active) {
          setIsMaximized(maximized)
        }
      } catch {
        // Ignore when window state query is unavailable.
      }
    }

    void syncMaximizedState()

    void appWindow
      .onResized(() => {
        void syncMaximizedState()
      })
      .then((unlisten) => {
        if (!active) {
          unlisten()
          return
        }
        unlistenResize = unlisten
      })
      .catch(() => {
        // Ignore resize listener errors outside Tauri runtime.
      })

    return () => {
      active = false
      unlistenResize?.()
    }
  }, [])

  const runWindowAction = (
    action: (appWindow: ReturnType<typeof getCurrentWindow>) => Promise<void>
  ) => {
    if (!isTauri()) {
      return
    }
    void action(getCurrentWindow())
  }

  const controls = [
    {
      id: "titlebar-minimize",
      label: "Minimize",
      onClick: () => runWindowAction((win) => win.minimize()),
      hoverClassName: "hover:bg-muted hover:text-foreground",
      icon: <MinusIcon className="size-3.5" />,
    },
    {
      id: "titlebar-maximize",
      label: isMaximized ? "Restore" : "Maximize",
      onClick: () => runWindowAction((win) => win.toggleMaximize()),
      hoverClassName: "hover:bg-muted hover:text-foreground",
      icon: isMaximized ? (
        <CopyIcon className="size-3.5" />
      ) : (
        <SquareIcon className="size-3.5" />
      ),
    },
    {
      id: "titlebar-close",
      label: "Close",
      onClick: () => runWindowAction((win) => win.close()),
      hoverClassName: "hover:bg-destructive hover:text-white",
      icon: <XIcon className="size-3.5" />,
    },
  ]

  return (
    <header
      data-tauri-drag-region
      className="flex h-8 w-full shrink-0 items-center justify-between bg-background pl-3 text-foreground select-none"
    >
      <div
        data-tauri-drag-region
        className="pointer-events-none flex min-w-0 items-center gap-2"
      >
        <Image
          src="/app-icon.png"
          alt="telegram-mega"
          width={18}
          height={18}
          draggable={false}
          className="size-4.5 shrink-0 rounded-full object-cover"
        />
        <span className="truncate text-xs font-medium text-foreground/85">
          telegram-mega
        </span>
      </div>

      <div className="flex h-full items-center">
        {controls.map((control) => (
          <button
            key={control.id}
            id={control.id}
            type="button"
            aria-label={control.label}
            onClick={control.onClick}
            className={cn(
              "inline-flex h-full w-11 items-center justify-center text-muted-foreground transition-colors",
              control.hoverClassName
            )}
          >
            {control.icon}
          </button>
        ))}
      </div>
    </header>
  )
}

export default Titlebar
