"""Split and merge PDFs without loading the translation runtime."""

import argparse
import os
from pathlib import Path

import pymupdf


def count_pages(source: Path) -> int:
    with pymupdf.open(source) as document:
        count = document.page_count
        if count < 1:
            raise ValueError("原 PDF 没有页面")
    return count


def extract_page(source: Path, page_number: int, destination: Path) -> None:
    with pymupdf.open(source) as document:
        if page_number < 1 or page_number > document.page_count:
            raise ValueError(f"页码超出范围：{page_number}")
        with pymupdf.open() as page:
            page.insert_pdf(document, from_page=page_number - 1, to_page=page_number - 1)
            page.save(destination)


def merge_pdf(pages: list[Path], destination: Path) -> None:
    if not pages:
        raise ValueError("没有可合并的译文页面")
    with pymupdf.open() as merged:
        for path in pages:
            with pymupdf.open(path) as page:
                if page.page_count != 1:
                    raise ValueError(f"译文页面数量不正确：{path.name}")
                merged.insert_pdf(page)
        merged.subset_fonts(fallback=True)
        merged.save(destination, garbage=4, deflate=True, deflate_fonts=True)


def compact_pdf(source: Path) -> None:
    compacted = source.with_suffix(".compacted.pdf")
    with pymupdf.open(source) as document:
        document.subset_fonts(fallback=True)
        document.save(compacted, garbage=4, deflate=True, deflate_fonts=True)
    os.replace(compacted, source)


def main() -> None:
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="command", required=True)
    count = commands.add_parser("count")
    count.add_argument("source", type=Path)
    extract = commands.add_parser("extract")
    extract.add_argument("source", type=Path)
    extract.add_argument("page_number", type=int)
    extract.add_argument("destination", type=Path)
    merge = commands.add_parser("merge")
    merge.add_argument("destination", type=Path)
    merge.add_argument("pages", nargs="+", type=Path)
    compact = commands.add_parser("compact")
    compact.add_argument("source", type=Path)
    args = parser.parse_args()
    if args.command == "count":
        print(count_pages(args.source), flush=True)
    elif args.command == "extract":
        extract_page(args.source, args.page_number, args.destination)
    elif args.command == "compact":
        compact_pdf(args.source)
    else:
        merge_pdf(args.pages, args.destination)


if __name__ == "__main__":
    main()
