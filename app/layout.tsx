import { Geist, Geist_Mono, Manrope } from "next/font/google"

import "./globals.css"
import { ThemeProvider } from "@/components/theme-provider"
import { SmoothScrollArea } from "@/components/smooth-scroll-area"
import { Titlebar } from "@/components/titlebar"
import { cn } from "@/lib/utils";

const manrope = Manrope({subsets:['latin'],variable:'--font-sans'})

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
      className={cn("antialiased", fontMono.variable, "font-sans", manrope.variable)}
    >
      <body>
        <ThemeProvider>
          <div className="flex h-svh flex-col overflow-hidden">
            <Titlebar />
            <SmoothScrollArea className="flex-1">{children}</SmoothScrollArea>
          </div>
        </ThemeProvider>
      </body>
    </html>
  )
}
