import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Paperly has its own UI; hide Next.js's development-only route inspector.
  devIndicators: false,
  // 开发服务与生产构建不能共用缓存；并行运行 build 会令 dev 引用的 chunk 消失。
  distDir: process.env.NODE_ENV === "development" ? ".next-dev" : ".next",
  experimental: {
    serverActions: { bodySizeLimit: "55mb" },
    // Proxy 会克隆并缓存请求体，默认只保留 10 MB；PDF 上传接口需要完整收到文件。
    proxyClientMaxBodySize: "55mb",
  },
  // pdfjs-dist 在服务端需要动态加载 pdf.worker.mjs，走 webpack 打包会丢失该文件，
  // 故将其作为外部包，让 Node 直接加载原始模块。
  serverExternalPackages: ["pdfjs-dist"],
  async rewrites() {
    return [
      {
        source: "/.well-known/apple-app-site-association",
        destination: "/api/apple-app-site-association",
      },
    ];
  },
};

export default nextConfig;
