import type { NextConfig } from "next";

// نفس الكود بيتبني مرتين: للويب، ولتطبيق الويندوز (سيرفر مستقل ومعاه قاعدة البيانات)
const desktop = !!process.env.ASALA_BUILD_DESKTOP;
const config: NextConfig = {
  ...(desktop ? { output: "standalone" as const, distDir: ".next-desktop", outputFileTracingRoot: __dirname } : {}),
  poweredByHeader: false,
  // PGlite is only for running locally without a database; never ship it to Vercel.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  outputFileTracingExcludes: { "/*": ["node_modules/@electric-sql/**", ".data*/**", "desktop/**", "docs/**", ".git/**"] },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
          { key: "X-Robots-Tag", value: "noindex" },
        ],
      },
    ];
  },
};
export default config;
