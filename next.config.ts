import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin();

const nextConfig: NextConfig = {
  output: "standalone", // 方便 Azure 部署
  images: {
    remotePatterns: [],
  },
};

export default withNextIntl(nextConfig);