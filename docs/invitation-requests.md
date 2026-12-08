# 邀请申请

登录页提供申请表。首次设置密码发现邮箱未受邀时，会展开申请表并带入邮箱。申请不会创建 Auth 账号或会员资格。

上线前：

1. 在 Supabase 执行 `supabase/migrations/0006_invitation_requests.sql`。
2. 配置 `RESEND_API_KEY`、`PAPERLY_INVITE_FROM_EMAIL`（已验证域名的发件地址）、`PAPERLY_INVITE_REVIEW_EMAIL`（管理员收件邮箱），然后重新部署。发送 API 参考：https://resend.com/docs/api-reference/emails/send-email 。未配置时表单会明确提示申请通道暂未开放。
3. 提交一份测试申请，确认管理员邮箱收件。申请内容使用纯文本，不包含密码。

收到申请后人工判断。通过时，在受信任终端运行：

```sh
PAPERLY_INVITE_EMAIL='applicant@example.com' PAPERLY_INVITE_ROLE=member node scripts/invite-user.mjs
PAPERLY_INVITE_EMAIL='applicant@example.com' PAPERLY_INVITE_ROLE=member node scripts/invite-user.mjs --apply
```

再通过邮件通知申请人到登录页「首次设置或重置密码」完成邮箱验证码验证。拒绝申请时无需添加会员资格。邮件中没有直接授权链接。

申请表只允许服务端 service role 读写。数据库会原子限制同一邮箱成功通知后 24 小时内重复申请，未通知成功时 5 分钟后可重试，全站每小时最多 30 个申请记录。通知失败的记录保留供管理员查看；定期在 Supabase 清理不再需要的申请信息。限流是基础保护，公开流量增大后应在入口补充 CAPTCHA。
