"use client"

import * as React from "react"
import {
  ClickScrollPlugin,
  OverlayScrollbars,
  type PartialOptions,
} from "overlayscrollbars"
import {
  OverlayScrollbarsComponent,
  type OverlayScrollbarsComponentRef,
} from "overlayscrollbars-react"
import Lenis from "lenis"
import "overlayscrollbars/overlayscrollbars.css"
import "lenis/dist/lenis.css"

import { cn } from "@/lib/utils"

const SCROLLBAR_OPTIONS: PartialOptions = {
  scrollbars: {
    theme: "os-theme-primary",
    visibility: "auto",
    autoHide: "never",
    clickScroll: true,
    dragScroll: true,
  },
}

if (typeof window !== "undefined") {
  OverlayScrollbars.plugin(ClickScrollPlugin)
}

/**
 * Scrollable viewport powered by OverlayScrollbars (transparent track,
 * detached primary-colored thumb) and Lenis smooth scrolling.
 */
export function SmoothScrollArea({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  const osRef = React.useRef<OverlayScrollbarsComponentRef<"div">>(null)
  const contentRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    const osInstance = osRef.current?.osInstance()
    const contentEl = contentRef.current
    if (!osInstance || !contentEl) {
      return
    }

    const { viewport, host } = osInstance.elements()

    const lenis = new Lenis({
      wrapper: viewport,
      content: contentEl,
      eventsTarget: viewport,
      smoothWheel: true,
      lerp: 0.08,
      wheelMultiplier: 1,
      autoRaf: true,
      autoResize: true,
      allowNestedScroll: "smooth",
      anchors: true,
    })

    // Hand control cleanly to OverlayScrollbars when grabbing/clicking the thumb.
    const onScrollbarPointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest(".os-scrollbar")
      ) {
        lenis.reset()
      }
    }

    host.addEventListener("pointerdown", onScrollbarPointerDown, {
      capture: true,
    })

    return () => {
      host.removeEventListener("pointerdown", onScrollbarPointerDown, {
        capture: true,
      })
      lenis.destroy()
    }
  }, [])

  return (
    <OverlayScrollbarsComponent
      ref={osRef}
      options={SCROLLBAR_OPTIONS}
      className={cn("min-h-0 w-full", className)}
    >
      <div ref={contentRef} className="min-h-full">
        {children}
      </div>
    </OverlayScrollbarsComponent>
  )
}

export default SmoothScrollArea
