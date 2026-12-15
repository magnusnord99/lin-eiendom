"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Menyen ble tegnet før samtalen ble merket som lest; hent tallene på nytt.
export default function OppdaterMeny() {
  const router = useRouter();
  useEffect(() => router.refresh(), [router]);
  return null;
}
