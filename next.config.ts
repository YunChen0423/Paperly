import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  experimental: {
    serverActions: { bodySizeLimit: "55mb" },
  },
  // pdfjs-dist 在服务端需要动态加载 pdf.worker.mjs，走 webpack 打包会丢失该文件，
  // 故将其作为外部包，让 Node 直接加载原始模块。
  serverExternalPackages: ["pdfjs-dist"],
};

export default nextConfig;
