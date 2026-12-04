import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  // Share-card fonts are read from disk when the card is drawn (or redrawn after its hour).
  outputFileTracingIncludes: Object.fromEntries(
    ["", "/plan/[mint]", "/story", "/report", "/method"].flatMap((r) => [`${r}/opengraph-image`, `${r}/twitter-image`]).map((k) => [k, ["./assets/fonts/**"]]),
  ),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
