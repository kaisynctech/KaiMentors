import type { NextConfig } from "next";

// The app lives on mentors.kaisyncgroup.com.
// kaisyncgroup.com is the company's domain: until it has its own page, send it to the app.
const groupHosts = ["kaisyncgroup.com", "www.kaisyncgroup.com"];
// The old vercel.app address sends people to the new one. /api stays answered there,
// so webhooks and payment callbacks already pointed at it keep working.
const oldAppHost = "kaimentors.vercel.app";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  transpilePackages: ["mp4box"],
  async redirects() {
    return [
      ...groupHosts.map((host) => ({
        source: "/:path*",
        has: [{ type: "host" as const, value: host }],
        destination: "https://mentors.kaisyncgroup.com/:path*",
        permanent: false,
      })),
      {
        source: "/:path((?!api/).*)",
        has: [{ type: "host" as const, value: oldAppHost }],
        destination: "https://mentors.kaisyncgroup.com/:path",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
