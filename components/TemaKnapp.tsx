"use client";

import { Moon, Sun } from "lucide-react";

export default function TemaKnapp({ className = "" }: { className?: string }) {
  function bytt() {
    const rot = document.documentElement;
    const neste = rot.dataset.theme === "dark" ? "light" : "dark";
    rot.dataset.theme = neste;
    try {
      localStorage.setItem("tema", neste);
    } catch {}
  }

  return (
    <button
      type="button"
      onClick={bytt}
      aria-label="Bytt mellom lys og mørk modus"
      title="Bytt mellom lys og mørk modus"
      className={`p-2 rounded-md transition-colors ${className}`}
    >
      <Moon className="w-5 h-5 dark:hidden" />
      <Sun className="w-5 h-5 hidden dark:block" />
    </button>
  );
}
