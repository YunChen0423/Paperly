"use client";

import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DEFAULT_PAPER_TYPES } from "@/config/default-paper-types";
import type { Project } from "@/types/project";
import type { ReadingStatus } from "@/types/paper";
import type { Paper } from "@/types/paper";

export type PaperFilterState = {
  search: string;
  status: ReadingStatus | "all";
  paperType: string | "all";
  projectId: string | "all";
  year: string;
  publicationSource: string;
};

const STATUSES: ReadingStatus[] = ["To Read", "Reading", "Read", "Archived"];

export function PaperFilters({
  value,
  onChange,
  projects,
  papers,
}: {
  value: PaperFilterState;
  onChange: (value: PaperFilterState) => void;
  projects: Project[];
  papers: Paper[];
}) {
  const years = [...new Set(papers.map((paper) => paper.published_at?.match(/^\d{4}/)?.[0]).filter((year): year is string => Boolean(year)))].sort().reverse();
  const sources = [...new Set(papers.map((paper) => paper.publication_source?.trim()).filter((source): source is string => Boolean(source)))].sort((a, b) => a.localeCompare(b, "zh-CN"));
  return (
    <div className="flex w-max min-w-full flex-nowrap items-center gap-2">
      <Input
        value={value.search}
        onChange={(event) => onChange({ ...value, search: event.target.value })}
        placeholder="搜索标题 / 关键词…"
        className="w-64"
      />

      <Select
        value={value.status}
        onValueChange={(status) =>
          onChange({ ...value, status: status as PaperFilterState["status"] })
        }
      >
        <SelectTrigger className="w-[150px]">
          <SelectValue placeholder="阅读状态" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">全部状态</SelectItem>
          {STATUSES.map((item) => (
            <SelectItem key={item} value={item}>
              {item}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={value.year} onValueChange={(year) => onChange({ ...value, year })}>
        <SelectTrigger className="w-[130px]"><SelectValue placeholder="发表年份" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">全部年份</SelectItem>
          {years.map((year) => <SelectItem key={year} value={year}>{year}</SelectItem>)}
          <SelectItem value="unknown">时间待补充</SelectItem>
        </SelectContent>
      </Select>

      <Select value={value.publicationSource} onValueChange={(publicationSource) => onChange({ ...value, publicationSource })}>
        <SelectTrigger className="w-[180px]"><SelectValue placeholder="会议 / 来源" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">全部会议 / 来源</SelectItem>
          {sources.map((source) => <SelectItem key={source} value={source}>{source}</SelectItem>)}
          <SelectItem value="unknown">来源待补充</SelectItem>
        </SelectContent>
      </Select>

      <Select
        value={value.paperType}
        onValueChange={(paperType) => onChange({ ...value, paperType })}
      >
        <SelectTrigger className="w-[150px]">
          <SelectValue placeholder="类型" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">全部类型</SelectItem>
          {DEFAULT_PAPER_TYPES.map((item) => (
            <SelectItem key={item} value={item}>
              {item}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select
        value={value.projectId}
        onValueChange={(projectId) => onChange({ ...value, projectId })}
      >
        <SelectTrigger className="w-[150px]">
          <SelectValue placeholder="Project" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">全部 Project</SelectItem>
          {projects.map((project) => (
            <SelectItem key={project.id} value={project.id}>
              {project.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
