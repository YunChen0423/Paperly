# Cloud Run PDF 翻译 Worker

Paperly 可以把高内存 PDF 排版与翻译交给一个共享的 Google Cloud Run
服务，Render 主站继续使用免费实例。每个请求仍由 Paperly 校验登录用户和论文
所有权；Worker 只会收到一小时内有效的原文下载 URL 和译文上传 URL，不持有
Supabase 或 R2 的长期密钥。

## 1. 创建 Google Cloud 资源

在 Google Cloud Console 创建项目、绑定结算账号，并安装、登录 `gcloud`。以下
示例使用新加坡区域，命令中的 `PROJECT_ID` 换成实际项目 ID：

```sh
gcloud config set project PROJECT_ID
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com
gcloud artifacts repositories create paperly --repository-format=docker --location=asia-southeast1
gcloud builds submit \
  --config cloudbuild.worker.yaml \
  --substitutions _IMAGE=asia-southeast1-docker.pkg.dev/PROJECT_ID/paperly/pdf-worker:latest
```

生成一段只供主站与 Worker 使用的随机密钥：

```sh
openssl rand -hex 32
```

在 Secret Manager 中创建 `paperly-worker-secret` 和 `paperly-hunyuan-key`，
分别保存随机密钥和混元 API 密钥。Cloud Run 的服务账号需要
`Secret Manager Secret Accessor` 权限。

## 2. 部署 Worker

```sh
gcloud run deploy paperly-pdf-worker \
  --image asia-southeast1-docker.pkg.dev/PROJECT_ID/paperly/pdf-worker:latest \
  --region asia-southeast1 \
  --platform managed \
  --allow-unauthenticated \
  --memory 2Gi \
  --cpu 1 \
  --concurrency 1 \
  --min 0 \
  --max 1 \
  --timeout 3600 \
  --set-env-vars PDF_TRANSLATION_THREADS=1,HUNYUAN_BASE_URL=https://tokenhub.tencentmaas.com/v1,HUNYUAN_MODEL=hy-mt2-pro \
  --set-secrets TRANSLATION_WORKER_SECRET=paperly-worker-secret:latest,HUNYUAN_API_KEY=paperly-hunyuan-key:latest
```

这里的 `--allow-unauthenticated` 只是允许 Render 访问入口；`/translate` 仍要求
`TRANSLATION_WORKER_SECRET`。不要把该密钥放进浏览器公开变量。

Worker 会逐页提取、翻译并整理字体。每页翻译使用独立的 Python 进程，完成后释放
版面识别模型；只保留压缩后的单页 PDF，最后由轻量进程按页码合并。主站会在每页
完成后更新进度。`PDF_TRANSLATION_MEMORY_LIMIT_MB` 可覆盖默认的 1850 MiB
安全阈值；达到阈值时任务会给出明确错误，Cloud Run 日志会记录各阶段峰值内存。
2 GiB 实例仍需用实际论文验证，尤其是单页含大图或复杂矢量内容的 PDF。

## 3. 配置 Render 主站

在 Paperly 的 Render Environment 添加：

```dotenv
PDF_TRANSLATION_MODE=hunyuan
PDF_TRANSLATION_WORKER_URL=https://实际的-cloud-run-url
PDF_TRANSLATION_WORKER_SECRET=与-worker-secret-完全相同的值
HUNYUAN_MODEL=hy-mt2-pro
```

主站必须继续保留完整 R2 配置，以便为单次任务签发临时下载和上传 URL。混元
API 密钥可以从 Render 删除，只保留在 Cloud Run。

## 4. 验证

```sh
curl -fsS https://实际的-cloud-run-url/health
```

预期返回 `{"ok":true}`。随后在 Paperly 登录两个不同账号分别翻译论文；数据
权限仍由 Supabase RLS 和主站的 `owner_id` 条件隔离，共享 Worker 不会改变用户
可访问的数据范围。
