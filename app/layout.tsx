import type { Metadata } from "next";
import { Geist } from "next/font/google";
import "./globals.css";
import SessionProvider from "@/components/SessionProvider";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Yappuccino AS – Eiendomsutvikling",
  // Samme bilde som logoen, så et bytte i admin også gir nytt ikon i fanen.
  icons: { icon: "/logo", apple: "/logo" },
  // Lagt på hjemskjermen på iPhone åpnes siden som en egen app, uten Safari rundt.
  appleWebApp: { capable: true, title: "Yappuccino", statusBarStyle: "default" },
  description:
    "Yappuccino AS kjøper boliger som trenger renovering, pusser dem opp og selger eller leier dem ut.",
};

// Setter tema før første tegning, så siden ikke blinker lyst i mørk modus.
// Lagret valg vinner; ellers følges maskinens innstilling.
const temaSkript = `(function(){try{var m=matchMedia("(prefers-color-scheme: dark)"),d=document.documentElement,l=localStorage.getItem("tema");d.dataset.theme=l==="dark"||l==="light"?l:m.matches?"dark":"light";m.addEventListener("change",function(e){if(!localStorage.getItem("tema"))d.dataset.theme=e.matches?"dark":"light"})}catch(e){}})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="no" className={`${geistSans.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: temaSkript }} />
      </head>
      <body className="min-h-full flex flex-col">
        <SessionProvider>{children}</SessionProvider>
      </body>
    </html>
  );
}
