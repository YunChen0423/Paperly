# 邀请制账号与旧文件迁移

状态：代码已准备，**不要跳过下列顺序直接开启登录**。`PAPERLY_AUTH_ENABLED` 在本地默认关闭；生产环境未开启时会返回 503，避免不小心公开共享数据。

## 安全边界

- 受邀账号才有 `app_members` 记录；数据库 RLS 同时要求会员资格和 `owner_id = auth.uid()`。
- 新邀请在登录页填写邮箱和新密码，验证邮件中的 6 位验证码后才保存密码；`password_set_at` 为空时，Proxy 与 RLS 都拒绝资料访问。
- 部署密码登录版本后，运行 `node scripts/require-password-setup.mjs --apply`，让已有会员完成一次密码设置。
- 普通页面、Server Actions 和文件接口使用用户会话。仅离线脚本与已授权的后台翻译任务使用服务角色；该密钥不进入浏览器。
- 旧 Supabase 公共 PDF 必须迁移并关闭 bucket 的公开访问，才能完成文件隔离。R2 bucket 保持私有；文件由 Paperly 服务端按用户权限转发。
- AI 文本调用每账号每日最多 50 次、全站每日最多 500 次（UTC 日期），由数据库原子计数；如需更改额度，应修改迁移函数并评估实际费用。

## 激活顺序

1. 暂停导入、编辑及自动翻译。运行 `node scripts/backup-paperly.mjs`；将生成的 `backups/<时间>/` 目录妥善保管，不要提交 Git。检查 `manifest.json` 中表和文件数量。
2. 在 Supabase SQL Editor 中执行 `supabase/migrations/0002_private_accounts.sql`。执行后先不要设置 `PAPERLY_AUTH_ENABLED=true`。
3. 设置服务端环境变量 `NEXT_PUBLIC_SITE_URL` 为网站真实 Origin，在 Supabase Auth 中配置相同的 Site URL、邮件 Redirect URL 与自定义 SMTP。将 Magic Link 邮件模板改为显示 `{{ .Token }}` 的 6 位验证码。关闭开放注册；应用验证码接口使用 `shouldCreateUser: false`。
4. 设置 `PAPERLY_INVITE_EMAIL` 为现有数据所有者邮箱，`PAPERLY_INVITE_ROLE=owner`。先运行 `node scripts/invite-user.mjs` 预览；确认后运行 `node scripts/invite-user.mjs --apply`。脚本只创建 Auth 账号和会员资格，不发送邀请链接；用户自行在登录页请求验证码并设置密码。
5. 设置 `PAPERLY_LEGACY_OWNER_EMAIL` 为同一邮箱。先运行 `node scripts/claim-legacy-data.mjs` 预览；确认备份后运行 `node scripts/claim-legacy-data.mjs --apply --backup <备份目录>`。再次运行预览，确认未归属记录数全为 0。
6. 运行 `node scripts/migrate-legacy-files.mjs --backup <备份目录>` 预览；确认后运行相同命令并加 `--apply`。脚本逐个复制到 R2、比较 SHA-256、再切换数据库引用；旧文件不删除。迁移期间不要编辑论文。
7. 运行 `node scripts/lock-legacy-bucket.mjs --backup <备份目录>`，确认没有旧链接；验证原文、译文、封面及下载都可用后，再加 `--apply` 将旧 `pdfs` bucket 改为私有。仍不删除旧对象。
8. 将 `PAPERLY_AUTH_ENABLED=true` 写入本地与部署平台的服务端环境变量并重启。用所有者账号及第二个受邀测试账号检查列表、详情、文件 URL、编辑、删除、AI 和翻译的隔离。

不要把 `SUPABASE_SERVICE_ROLE_KEY`、R2 密钥、数据库备份或带签名的 R2 URL 放到 Git、日志、截图或客户端环境变量。开放注册以后可以另做入口，但仍应保留会员审批或调整 RLS，并配合邮件验证、防滥用和 AI 额度。
