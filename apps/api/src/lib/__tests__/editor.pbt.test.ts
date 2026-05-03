/**
 * PBT: Editor Document Serialization Round-Trip — P2
 */

import * as fc from "fast-check";
import { describe, it } from "vitest";
import {
  serializeEditorDocument,
  deserializeEditorDocument,
  type EditorDocumentRecord,
} from "../prettyPrinter.js";

const editorDocArb: fc.Arbitrary<EditorDocumentRecord> = fc.record({
  documentId: fc.uuid(),
  ownerId: fc.uuid(),
  title: fc.string({ minLength: 1, maxLength: 200 }),
  reportType: fc.constantFrom("lab_report", "research_paper", "assignment", "thesis_chapter", "custom"),
  citationStyle: fc.constantFrom("apa", "mla", "ieee", "chicago"),
  contentHash: fc.hexaString({ minLength: 64, maxLength: 64 }),
  collaboratorCount: fc.nat({ max: 50 }),
});

function stripTimestamp(json: string): Record<string, unknown> {
  const parsed = JSON.parse(json) as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      const inner = value as Record<string, unknown>;
      const { serializedAt: _ts, ...rest } = inner;
      result[key] = rest;
    } else {
      result[key] = value;
    }
  }
  return result;
}

describe("P2 — EditorDocument Round-Trip", () => {
  it("serialize(deserialize(serialize(D))) ≡ serialize(D)", () => {
    fc.assert(
      fc.property(editorDocArb, (doc) => {
        const first = serializeEditorDocument(doc);
        const deserialized = deserializeEditorDocument(first);
        const second = serializeEditorDocument(deserialized);
        const cleanFirst = JSON.stringify(stripTimestamp(first));
        const cleanSecond = JSON.stringify(stripTimestamp(second));
        if (cleanFirst !== cleanSecond) {
          throw new Error(`Round-trip mismatch:\nFirst:  ${cleanFirst}\nSecond: ${cleanSecond}`);
        }
        return true;
      }),
      { numRuns: 100 },
    );
  });
});
