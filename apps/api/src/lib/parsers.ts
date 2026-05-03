/**
 * File parsers — extract structured text content from PDF, PPTX, and images.
 *
 * PDF:   pdf-parse npm package
 * PPTX:  officeparser npm package
 * Image: OCR stub (real implementation would call AWS Textract)
 */

import { logger } from "./logger.js";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export interface Section {
  title: string;
  content: string;
  pageOrSlide: number;
}

export interface ParsedContent {
  text: string;
  sections: Section[];
  pageCount: number;
  isOcrStub?: boolean;
}

// ─────────────────────────────────────────────
// PDF parser
// ─────────────────────────────────────────────

/**
 * Parse a PDF buffer and extract text content with page-level sections.
 */
export async function parsePdf(buffer: Buffer): Promise<ParsedContent> {
  // Dynamic import to avoid issues with CommonJS interop
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const pdfParse = (await import("pdf-parse")).default as (
    buffer: Buffer,
    options?: Record<string, unknown>,
  ) => Promise<{ text: string; numpages: number }>;

  const data = await pdfParse(buffer);

  const fullText: string = data.text ?? "";
  const pageCount: number = data.numpages ?? 1;

  // Split text into rough page sections by detecting page breaks
  const sections: Section[] = splitIntoSections(fullText, pageCount, "page");

  logger.info({ pageCount, textLength: fullText.length }, "PDF parsed");

  return {
    text: fullText,
    sections,
    pageCount,
  };
}

// ─────────────────────────────────────────────
// PPTX parser
// ─────────────────────────────────────────────

/**
 * Parse a PPTX buffer and extract slide text content.
 */
export async function parsePptx(buffer: Buffer): Promise<ParsedContent> {
  const officeParser = await import("officeparser");

  // officeparser expects a file path or buffer; use parseOfficeAsync with buffer
  const text: string = await new Promise((resolve, reject) => {
    officeParser.parseOffice(buffer, (data: string, err: Error | null) => {
      if (err) {
        reject(err);
      } else {
        resolve(data ?? "");
      }
    });
  });

  // Estimate slide count from content (officeparser doesn't expose slide count directly)
  const slideCount = estimateSlideCount(text);
  const sections: Section[] = splitIntoSections(text, slideCount, "slide");

  logger.info({ slideCount, textLength: text.length }, "PPTX parsed");

  return {
    text,
    sections,
    pageCount: slideCount,
  };
}

// ─────────────────────────────────────────────
// Image / OCR stub
// ─────────────────────────────────────────────

/**
 * Stub OCR for images and handwritten notes.
 * Real implementation would call AWS Textract or Google Vision.
 */
export async function parseImage(
  _buffer: Buffer,
  _mimeType: string,
): Promise<ParsedContent> {
  logger.info("OCR stub — real implementation would call AWS Textract");

  const stubText = "OCR_STUB: image content would be extracted here";

  return {
    text: stubText,
    sections: [
      {
        title: "Image Content",
        content: stubText,
        pageOrSlide: 1,
      },
    ],
    pageCount: 1,
    isOcrStub: true,
  };
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

/**
 * Split a block of text into sections by dividing evenly across page/slide count.
 * Attempts to detect headings (ALL CAPS lines or lines ending with ':') as section titles.
 */
function splitIntoSections(
  text: string,
  count: number,
  unit: "page" | "slide",
): Section[] {
  if (!text.trim()) {
    return [];
  }

  const lines = text.split("\n").filter((l) => l.trim().length > 0);

  if (lines.length === 0) {
    return [];
  }

  const linesPerSection = Math.max(1, Math.ceil(lines.length / Math.max(1, count)));
  const sections: Section[] = [];

  for (let i = 0; i < count; i++) {
    const start = i * linesPerSection;
    const end = Math.min(start + linesPerSection, lines.length);
    const sectionLines = lines.slice(start, end);

    if (sectionLines.length === 0) continue;

    // Try to detect a heading from the first non-empty line
    const firstLine = sectionLines[0]?.trim() ?? "";
    const isHeading =
      firstLine.length > 0 &&
      firstLine.length < 120 &&
      (firstLine === firstLine.toUpperCase() || firstLine.endsWith(":"));

    const title = isHeading
      ? firstLine.replace(/:$/, "").trim()
      : `${unit === "page" ? "Page" : "Slide"} ${i + 1}`;

    const content = isHeading
      ? sectionLines.slice(1).join("\n").trim()
      : sectionLines.join("\n").trim();

    sections.push({
      title,
      content,
      pageOrSlide: i + 1,
    });
  }

  return sections;
}

/**
 * Rough estimate of slide count from extracted PPTX text.
 * officeparser separates slides with newlines; we count paragraph breaks.
 */
function estimateSlideCount(text: string): number {
  // Count double-newline blocks as a proxy for slides
  const blocks = text.split(/\n{2,}/).filter((b) => b.trim().length > 0);
  return Math.max(1, blocks.length);
}
