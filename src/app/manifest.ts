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
        name: "Workspace Panitia",
        short_name: "Workspace",
        description: "Buka daftar workspace organisasi & personal",
        url: "/workspace",
      },
      {
        name: "Masuk Akun ITS",
        short_name: "Masuk",
        description: "Login dengan email @student.its.ac.id",
        url: "/login",
      },
    ],
  };
}
