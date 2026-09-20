# R2 文件存储切换

Paperly 仍用 Supabase 保存论文元数据。配置 R2 后，**新导入**的原文 PDF、自动生成的译文 PDF 和封面图写入私有 R2 bucket；旧 Supabase URL 不变，不自动迁移或删除。四个 R2 环境变量全部留空时，继续使用原有 Supabase Storage。只填一部分会明确报错，不会悄悄改回 Supabase。

1. 在 Cloudflare R2 创建 Standard 类 bucket，保持私有；创建仅限该 bucket 的 Object Read & Write API token。
2. 将 `.env.example` 中的 `R2_ACCOUNT_ID`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET` 填入本地 `.env.local` 和未来部署平台的服务端环境变量。不要把真实值提交 Git。
3. 在 R2 bucket 设置 CORS，仅允许网站的实际 Origin（本地预览例如 `http://localhost:3002`），允许 `GET`、`HEAD`，允许请求头 `Range`，暴露 `Content-Length`、`Content-Range`、`Accept-Ranges`。PDF.js 通过临时签名 URL 读取 PDF，这一步缺失时浏览器可能报 CORS 错误。
4. 重启应用，上传一篇测试 PDF，确认原文、译文、插图和封面可打开，并在 R2 控制台核对相应对象。确认后才考虑迁移旧文件。

访问 R2 文件时，应用先核对文件是否被论文记录引用，再返回一小时有效的签名读取 URL。**现阶段应用尚无账号级权限控制**，所以此检查不等于用户隔离；上线多人使用前仍须加入登录、数据归属和授权校验。旧 Supabase `pdfs` bucket 仍是公开的，只有迁移并修改旧链接后才能关闭其公开访问。
