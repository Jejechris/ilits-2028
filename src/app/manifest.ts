import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "INI LHO ITS! 2028 — Operations Platform",
    short_name: "ILITS 2028",
    description: "Platform operasional terpadu panitia INI LHO ITS! 2028 dengan mode baca offline Hari-H.",
    start_url: "/workspace",
    scope: "/",
    display: "standalone",
    background_color: "#f4f1ea",
    theme_color: "#0f1f38",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: "Workspace Panitia",
        short_name: "Workspace",
        description: "Buka daftar workspace organisasi & personal",
        url: "/workspace",
      },
      {
        name: "Arsip Offline Hari-H",
        short_name: "Offline",
        description: "Buka salinan rundown, pos, & VIP tersimpan saat sinyal drop",
        url: "/offline.html",
      },
    ],
  };
}
