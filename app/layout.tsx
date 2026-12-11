import { Geist_Mono, Manrope } from "next/font/google"

import "./globals.css"
import { SmoothScrollArea } from "@/components/smooth-scroll-area"
import { ThemeProvider } from "@/components/theme-provider"
import { Titlebar } from "@/components/titlebar"
import { Toaster } from "@/components/ui/sonner"
import { cn } from "@/lib/utils"

const manrope = Manrope({ subsets: ["latin"], variable: "--font-sans" })

const fontMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
})

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={cn(
        "antialiased",
        fontMono.variable,
        "font-sans",
        manrope.variable
      )}
    >
      <body>
        <ThemeProvider>
          <div className="flex h-svh flex-col overflow-hidden">
            <Titlebar />
            <SmoothScrollArea className="flex-1">{children}</SmoothScrollArea>
          </div>
          <Toaster position="top-right" />
        </ThemeProvider>
      </body>
    </html>
  )
}
