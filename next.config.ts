import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        // Samtykke- og invitasjonssidene skal aldri kunne vises i en ramme på et
        // annet nettsted (klikkapring).
        source: "/admin/:sti(koble-til|invitasjon|innlogging)/:rest*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        ],
      },
    ];
  },
};

export default nextConfig;
