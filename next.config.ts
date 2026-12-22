import type { NextConfig } from "next";

// kaisyncgroup.com is the company's domain. Until it has its own page, send it to the app.
const groupHosts = ["kaisyncgroup.com", "www.kaisyncgroup.com"];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  transpilePackages: ["mp4box"],
  async redirects() {
    return groupHosts.map((host) => ({
      source: "/:path*",
      has: [{ type: "host" as const, value: host }],
      destination: "https://mentors.kaisyncgroup.com/:path*",
      permanent: false,
    }));
  },
};

export default nextConfig;
