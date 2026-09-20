/** One-time, reviewable metadata repair. Run without --apply to preview changes. */
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/)
  .filter((line) => line && !line.startsWith("#") && line.includes("="))
  .map((line) => { const index = line.indexOf("="); return [line.slice(0, index), line.slice(index + 1).replace(/^['"]|['"]$/g, "")]; }));
const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const translated = new Map([
  ["Service Observer – Technology Enabled Unobtrusive User Research", "服务观察者：技术赋能的非侵入式用户研究"],
  ["Relational AI: Facilitating Intergroup Cooperation with Socially Aware Conversational Support", "关系型 AI：以社会情境感知对话促进群际合作"],
  ["Re-Configuring Participation and Engagement in Social Media-Mediated Co-creation", "社交媒体共创中的参与和互动重构"],
  ["Proxona: Supporting Creators' Sensemaking and Ideation with LLM-Powered Audience Personas", "Proxona：借助大模型受众画像支持创作者理解与创意构思"],
  ["Co-Creative Digital Twins: Circular and Sustainable Service Design in Smart Agriculture", "共创数字孪生：智慧农业中的循环与可持续服务设计"],
  ["Dispute Resolution as a Service: Leveraging Service Design and AI Assistance", "争议解决即服务：结合服务设计与 AI 辅助"],
  ["Enhancing Storyboard Production with Generative AI: A Case Study on Public Sector Digital Transformation", "生成式 AI 辅助故事板制作：公共部门数字化转型案例"],
  ["Exploring Digital Twins' Opportunities for Home Energy Sustainability: From a Service Design Approach", "从服务设计视角探索数字孪生促进家庭能源可持续性的机会"],
  ["History drives recall and exploration: Human-AI collaboration in the design of memory aid recommendation systems", "历史记录促进回忆与探索：记忆辅助推荐系统设计中的人机协作"],
  ["Redesigning Equine Air Transport: A Product-Service System to Empower the Horse-Owner Alliance", "重构马匹航空运输：赋能马主联盟的产品服务系统"],
  ["Generative AI in Service Design: An Explorative Diary Study in Discovery Process", "生成式人工智能在服务设计发现阶段的探索性日记研究"],
]);
const types = new Map([
  ["Service Observer", ["用户洞察", "工具方法论"]],
  ["Relational AI", ["用户洞察", "设计实践"]],
  ["Re-Configuring", ["工具方法论", "用户洞察"]],
  ["Proxona", ["用户洞察", "工具方法论"]],
  ["Co-Creative Digital Twins", ["设计实践", "工具方法论"]],
  ["Dispute Resolution", ["工具方法论", "设计实践"]],
  ["Enhancing Storyboard", ["设计实践", "用户洞察"]],
  ["Exploring Digital Twins", ["用户洞察", "设计实践"]],
  ["History drives", ["用户洞察", "工具方法论"]],
  ["Redesigning Equine", ["设计实践", "用户洞察"]],
  ["Generative AI in Service Design", ["用户洞察"]],
]);
// Publication details checked against the publisher's records for this library.
// No titles or other library data are sent to an external bibliography service.
const publicationByTitle = new Map([
  ["Service Observer – Technology Enabled Unobtrusive User Research", ["ServDes 2025", "2025-10", "10.21606/servdes2025.109"]],
  ["Generative AI in Service Design: An Explorative Diary Study in Discovery Process", ["ServDes 2025", "2025-10", "10.21606/servdes2025.44"]],
  ["Dispute Resolution as a Service: Leveraging Service Design and AI Assistance", ["ServDes 2025", "2025-10", "10.21606/servdes2025.68"]],
  ["Redesigning Equine Air Transport: A Product-Service System to Empower the Horse-Owner Alliance", ["ServDes 2025", "2025-10", "10.21606/servdes2025.60"]],
  ["Startup strategy creation service through the business model canvas and double-diamond", ["ServDes 2025", "2025-10", "10.21606/servdes2025.62"]],
  ["Relational AI: Facilitating Intergroup Cooperation with Socially Aware Conversational Support", ["CHI 2025", "2025-04", "10.1145/3706598.3713757"]],
  ["Proxona: Supporting Creators' Sensemaking and Ideation with LLM-Powered Audience Personas", ["CHI 2025", "2025-04", "10.1145/3706598.3714034"]],
]);

const { data: papers, error } = await client.from("papers").select("id,title,chinese_title,website_url,publication_source,paper_types,published_at");
if (error) throw error;
const apply = process.argv.includes("--apply");
let changed = 0;
for (const paper of papers) {
  const known = publicationByTitle.get(paper.title);
  const iasdr = paper.website_url?.match(/doi\.org\/(10\.21606\/iasdr\.2025\.\d+)/i);
  const patch = {};
  if (!paper.chinese_title && translated.has(paper.title)) patch.chinese_title = translated.get(paper.title);
  if (!paper.paper_types?.length) {
    const match = [...types].find(([start]) => paper.title.startsWith(start));
    if (match) patch.paper_types = match[1];
  }
  const source = known?.[0] ?? (iasdr ? "IASDR 2025" : null);
  const date = known?.[1] ?? (iasdr ? "2025-12" : null);
  if (!paper.publication_source && source) patch.publication_source = source;
  if ((!paper.published_at || !/^\d{4}-\d{2}/.test(paper.published_at)) && date) patch.published_at = date;
  if (known?.[2] && paper.website_url?.toLowerCase() !== `https://doi.org/${known[2]}`.toLowerCase()) patch.website_url = `https://doi.org/${known[2]}`;
  if (Object.keys(patch).length === 0) continue;
  changed++;
  console.log(JSON.stringify({ id: paper.id, title: paper.title, patch }));
  if (apply) {
    const { error: updateError } = await client.from("papers").update(patch).eq("id", paper.id);
    if (updateError) throw updateError;
  }
}
console.log(`${apply ? "已更新" : "待更新"} ${changed}/${papers.length} 篇`);
