import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "INI LHO ITS! 2028 — Operations Platform",
    short_name: "ILITS 2028",
    description: "Platform operasional terpadu panitia INI LHO ITS! 2028.",
    start_url: "/workspace",
    display: "standalone",
    background_color: "#f4f1ea",
    theme_color: "#0f1f38",
    shortcuts: [
      {
        name: "Mode Demo",
        short_name: "Demo",
        description: "Buka preview interaktif tanpa login",
        url: "/demo",
      },
      {
        name: "Keuangan (Demo)",
        short_name: "Keuangan",
        description: "Lihat ringkasan & arus kas",
        url: "/demo#keuangan",
      },
      {
        name: "Event Hub (Demo)",
        short_name: "Event Hub",
        description: "Lihat pos, VIP & progres tugas",
        url: "/demo#event",
      },
    ],
  };
}
