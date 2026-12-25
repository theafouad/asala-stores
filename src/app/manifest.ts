import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return { name: "أصالة لانجيري", short_name: "أصالة", start_url: "/", display: "standalone", dir: "rtl", lang: "ar", background_color: "#f4f1f4", theme_color: "#430f28", icons: [
    { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png" },
    { src: "/brand/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ] };
}
