import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // Copying a whole trial into a book is one save. 5 000 movements fit well under this.
      bodySizeLimit: "4mb",
    },
  },
};

export default nextConfig;
