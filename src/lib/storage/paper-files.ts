import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getServerClient } from "@/lib/db/client";
import { authEnabled } from "@/lib/auth/server";

export type PaperFileKind = "original" | "translation" | "translation-local" | "translation-hunyuan" | "translation-preview-local" | "translation-preview-hunyuan" | "cover" | "auto-cover";

const PAPER_SEARCH_INDEX_VERSION = 1;

export type StoredPaperSearchIndex = {
  version: typeof PAPER_SEARCH_INDEX_VERSION;
  paperId: string;
  title: string;
  indexedAt: string;
  pages: { page: number; text: string }[];
  references: {
    raw: string;
    doi: string | null;
    title: string | null;
  }[];
};

const r2Variables = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"] as const;
let r2Client: S3Client | undefined;

function r2Config() {
  const values = r2Variables.map((name) => process.env[name]?.trim() ?? "");
  if (values.every((value) => !value)) return null;
  if (values.some((value) => !value)) throw new Error("R2 配置不完整：需要 R2_ACCOUNT_ID、R2_ACCESS_KEY_ID、R2_SECRET_ACCESS_KEY 和 R2_BUCKET");
  const [accountId, accessKeyId, secretAccessKey, bucket] = values;
  return { accountId, accessKeyId, secretAccessKey, bucket };
}

function client(config: NonNullable<ReturnType<typeof r2Config>>): S3Client {
  return r2Client ??= new S3Client({
    region: "auto",
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
  });
}

export function paperFileUrl(paperId: string, kind: PaperFileKind): string {
  return `/api/papers/${paperId}/files/${kind}`;
}

function objectKey(paperId: string, kind: PaperFileKind): string {
  const suffix = kind === "original" || kind.startsWith("translation") ? "pdf" : "webp";
  return `papers/${paperId}/${kind}.${suffix}`;
}

function searchIndexKey(paperId: string): string {
  return `papers/${paperId}/search-index.json`;
}

export async function uploadPaperSearchIndex(index: StoredPaperSearchIndex): Promise<void> {
  const config = r2Config();
  if (!config) {
    if (authEnabled()) throw new Error("多账号模式需要配置私有 R2 文件存储");
    // 旧版单机模式没有私有对象存储；全文仍可通过元数据、高亮和卡片搜索。
    return;
  }
  await client(config).send(new PutObjectCommand({
    Bucket: config.bucket,
    Key: searchIndexKey(index.paperId),
    Body: Buffer.from(JSON.stringify(index)),
    ContentType: "application/json; charset=utf-8",
  }));
}

export async function readPaperSearchIndex(paperId: string): Promise<StoredPaperSearchIndex | null> {
  const config = r2Config();
  if (!config) return null;
  try {
    const result = await client(config).send(new GetObjectCommand({
      Bucket: config.bucket,
      Key: searchIndexKey(paperId),
    }));
    const raw = await result.Body?.transformToString();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredPaperSearchIndex;
    return parsed.version === PAPER_SEARCH_INDEX_VERSION && parsed.paperId === paperId ? parsed : null;
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    const name = error instanceof Error ? error.name : "";
    if (status === 404 || name === "NoSuchKey" || name === "NotFound") return null;
    throw error;
  }
}

export async function hasPaperSearchIndex(paperId: string): Promise<boolean> {
  const config = r2Config();
  if (!config) return false;
  try {
    await client(config).send(new HeadObjectCommand({ Bucket: config.bucket, Key: searchIndexKey(paperId) }));
    return true;
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    const name = error instanceof Error ? error.name : "";
    if (status === 404 || name === "NoSuchKey" || name === "NotFound") return false;
    throw error;
  }
}

export async function uploadPaperFile(paperId: string, kind: PaperFileKind, bytes: Buffer | ArrayBuffer, contentType: string): Promise<string> {
  const body = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  const config = r2Config();
  if (config) {
    await client(config).send(new PutObjectCommand({ Bucket: config.bucket, Key: objectKey(paperId, kind), Body: body, ContentType: contentType }));
    return paperFileUrl(paperId, kind);
  }
  if (authEnabled()) throw new Error("多账号模式需要配置私有 R2 文件存储");
  const storage = (await getServerClient()).storage.from("pdfs");
  const legacyKey = kind === "original" ? `${paperId}.pdf` :
    kind === "translation" ? `translations/${paperId}.pdf` :
    kind === "translation-local" ? `translations/local/${paperId}.pdf` :
    kind === "translation-hunyuan" ? `translations/hunyuan/${paperId}.pdf` :
    kind === "translation-preview-local" ? `translations/preview/local/${paperId}.pdf` :
    kind === "translation-preview-hunyuan" ? `translations/preview/hunyuan/${paperId}.pdf` :
    kind === "cover" ? `thumbnails/manual/${paperId}.webp` : `thumbnails/${paperId}.webp`;
  const { error } = await storage.upload(legacyKey, body, { contentType, upsert: kind !== "original" });
  if (error) throw error;
  const url = storage.getPublicUrl(legacyKey).data.publicUrl;
  return kind === "original" ? url : `${url}?v=${Date.now()}`;
}

export async function signedPaperFileUrl(paperId: string, kind: PaperFileKind): Promise<string> {
  const config = r2Config();
  if (!config) throw new Error("R2 尚未配置");
  return getSignedUrl(client(config), new GetObjectCommand({ Bucket: config.bucket, Key: objectKey(paperId, kind) }), { expiresIn: 3600 });
}

export async function signedPaperUploadUrl(paperId: string, kind: PaperFileKind): Promise<string> {
  const config = r2Config();
  if (!config) throw new Error("Cloud Run PDF 翻译需要配置私有 R2 文件存储");
  return getSignedUrl(client(config), new PutObjectCommand({
    Bucket: config.bucket,
    Key: objectKey(paperId, kind),
    ContentType: "application/pdf",
  }), { expiresIn: 3600 });
}

export async function readablePaperFileUrl(source: string, expectedPaperId?: string): Promise<string> {
  const match = /^\/api\/papers\/([0-9a-f-]{36})\/files\/(original|translation|translation-local|translation-hunyuan|translation-preview-local|translation-preview-hunyuan|cover|auto-cover)$/i.exec(source);
  if (match && authEnabled() && match[1] !== expectedPaperId) {
    throw new Error("文件与当前论文不匹配");
  }
  return match ? signedPaperFileUrl(match[1], match[2] as PaperFileKind) : source;
}

export async function fetchPaperFile(source: string, init?: RequestInit, expectedPaperId?: string): Promise<Response> {
  return fetch(await readablePaperFileUrl(source, expectedPaperId), init);
}
