import type { MetadataRoute } from "next";

// Gjør at appen kan legges på hjemskjermen og åpnes uten nettleserens rammer.
// Den starter i admin; er man ikke logget inn, havner man på innloggingen.
// Ikonet er samme bilde som logoen, så et bytte i admin gir også nytt appikon
// (på iPhone først når appen legges til på nytt).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Yappuccino",
    short_name: "Yappuccino",
    description: "Prosjekter, økonomi, timer og chat for Yappuccino AS.",
    lang: "no",
    id: "/admin",
    start_url: "/admin",
    scope: "/",
    display: "standalone",
    background_color: "#0E1621",
    theme_color: "#1B3A5C",
    icons: [{ src: "/logo", sizes: "any", purpose: "any" }],
  };
}
