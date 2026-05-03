/**
 * PBT: Template Visibility Isolation — P6
 * A student only sees templates where institutionId + collegeId + departmentId all match.
 */

import * as fc from "fast-check";
import { describe, it, expect } from "vitest";
import { isTemplateVisibleToStudent, type TemplateProfile } from "../professor.service.js";

const profileArb: fc.Arbitrary<TemplateProfile> = fc.record({
  institutionId: fc.uuid(),
  collegeId: fc.uuid(),
  departmentId: fc.uuid(),
});

describe("P6 — Template Visibility Isolation", () => {
  it("template is visible only when all three IDs match", () => {
    fc.assert(
      fc.property(profileArb, profileArb, (template, student) => {
        const visible = isTemplateVisibleToStudent(template, student);
        const shouldBeVisible =
          template.institutionId === student.institutionId &&
          template.collegeId === student.collegeId &&
          template.departmentId === student.departmentId;
        return visible === shouldBeVisible;
      }),
      { numRuns: 200 },
    );
  });

  it("template is always visible when profiles are identical", () => {
    fc.assert(
      fc.property(profileArb, (profile) => {
        return isTemplateVisibleToStudent(profile, profile) === true;
      }),
      { numRuns: 200 },
    );
  });

  it("template is not visible when only institutionId differs", () => {
    fc.assert(
      fc.property(profileArb, fc.uuid(), (profile, differentInstitution) => {
        if (differentInstitution === profile.institutionId) return true; // skip equal case
        const template = { ...profile, institutionId: differentInstitution };
        return isTemplateVisibleToStudent(template, profile) === false;
      }),
      { numRuns: 200 },
    );
  });
});
