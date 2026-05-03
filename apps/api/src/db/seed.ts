/**
 * Seed script: populates institutions, colleges, and departments.
 * Requirement 12.8: minimum 50 institutions × 20 departments each.
 */

import pg from "pg";

const DATABASE_URL = process.env["DATABASE_URL"];
if (!DATABASE_URL) {
  console.error("DATABASE_URL environment variable is required");
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: DATABASE_URL });

// ─────────────────────────────────────────────
// Seed data
// ─────────────────────────────────────────────

const INSTITUTIONS: Array<{ name: string }> = [
  { name: "Massachusetts Institute of Technology" },
  { name: "Stanford University" },
  { name: "Harvard University" },
  { name: "California Institute of Technology" },
  { name: "University of Cambridge" },
  { name: "University of Oxford" },
  { name: "ETH Zurich" },
  { name: "Imperial College London" },
  { name: "University of Chicago" },
  { name: "Princeton University" },
  { name: "Yale University" },
  { name: "Columbia University" },
  { name: "University of Pennsylvania" },
  { name: "Cornell University" },
  { name: "University of Michigan" },
  { name: "University of California, Berkeley" },
  { name: "University of California, Los Angeles" },
  { name: "University of Texas at Austin" },
  { name: "Georgia Institute of Technology" },
  { name: "Carnegie Mellon University" },
  { name: "Duke University" },
  { name: "Johns Hopkins University" },
  { name: "Northwestern University" },
  { name: "University of Washington" },
  { name: "New York University" },
  { name: "Boston University" },
  { name: "University of Toronto" },
  { name: "McGill University" },
  { name: "University of British Columbia" },
  { name: "University of Melbourne" },
  { name: "University of Sydney" },
  { name: "Australian National University" },
  { name: "University of Auckland" },
  { name: "National University of Singapore" },
  { name: "Nanyang Technological University" },
  { name: "University of Hong Kong" },
  { name: "Peking University" },
  { name: "Tsinghua University" },
  { name: "University of Tokyo" },
  { name: "Seoul National University" },
  { name: "Indian Institute of Technology Bombay" },
  { name: "Indian Institute of Technology Delhi" },
  { name: "Indian Institute of Technology Madras" },
  { name: "University of Edinburgh" },
  { name: "King's College London" },
  { name: "University College London" },
  { name: "Technical University of Munich" },
  { name: "Delft University of Technology" },
  { name: "KU Leuven" },
  { name: "University of Amsterdam" },
  { name: "Sorbonne University" },
  { name: "École Polytechnique" },
  { name: "University of Zurich" },
  { name: "University of Vienna" },
  { name: "Sapienza University of Rome" },
];

// Each institution gets one college named after it; departments are shared across all colleges.
const COLLEGE_SUFFIX = "College of";

const DEPARTMENTS: string[] = [
  "Computer Science and Engineering",
  "Electrical and Electronics Engineering",
  "Mechanical Engineering",
  "Civil and Structural Engineering",
  "Chemical Engineering",
  "Biomedical Engineering",
  "Aerospace Engineering",
  "Materials Science and Engineering",
  "Environmental Engineering",
  "Industrial and Systems Engineering",
  "Mathematics and Statistics",
  "Physics",
  "Chemistry",
  "Biology and Life Sciences",
  "Biochemistry and Molecular Biology",
  "Neuroscience",
  "Economics",
  "Business Administration and Management",
  "Finance and Accounting",
  "Psychology",
  "Sociology",
  "Political Science and International Relations",
  "History",
  "Philosophy",
  "Linguistics and Language Studies",
  "Architecture and Urban Planning",
  "Law",
  "Medicine and Clinical Sciences",
  "Nursing and Health Sciences",
  "Education and Pedagogy",
];

// ─────────────────────────────────────────────
// Seed runner
// ─────────────────────────────────────────────

async function seed(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    console.log(`Seeding ${INSTITUTIONS.length} institutions...`);

    for (const inst of INSTITUTIONS) {
      // Upsert institution
      const instResult = await client.query<{ id: string }>(
        `INSERT INTO institutions (name)
         VALUES ($1)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [inst.name],
      );

      let institutionId: string;
      if (instResult.rows.length > 0) {
        institutionId = instResult.rows[0]!.id;
      } else {
        // Already exists — fetch id
        const existing = await client.query<{ id: string }>(
          "SELECT id FROM institutions WHERE name = $1",
          [inst.name],
        );
        institutionId = existing.rows[0]!.id;
      }

      // Create one college per institution
      const collegeName = `${COLLEGE_SUFFIX} ${inst.name}`;
      const collegeResult = await client.query<{ id: string }>(
        `INSERT INTO colleges (name, institution_id)
         VALUES ($1, $2)
         ON CONFLICT (institution_id, name) DO NOTHING
         RETURNING id`,
        [collegeName, institutionId],
      );

      let collegeId: string;
      if (collegeResult.rows.length > 0) {
        collegeId = collegeResult.rows[0]!.id;
      } else {
        const existing = await client.query<{ id: string }>(
          "SELECT id FROM colleges WHERE institution_id = $1 AND name = $2",
          [institutionId, collegeName],
        );
        collegeId = existing.rows[0]!.id;
      }

      // Create all departments for this college
      for (const deptName of DEPARTMENTS) {
        await client.query(
          `INSERT INTO departments (name, college_id)
           VALUES ($1, $2)
           ON CONFLICT (college_id, name) DO NOTHING`,
          [deptName, collegeId],
        );
      }
    }

    await client.query("COMMIT");

    // Report counts
    const instCount = await client.query<{ count: string }>("SELECT COUNT(*) FROM institutions");
    const collegeCount = await client.query<{ count: string }>("SELECT COUNT(*) FROM colleges");
    const deptCount = await client.query<{ count: string }>("SELECT COUNT(*) FROM departments");

    console.log(`\nSeed complete:`);
    console.log(`  Institutions : ${instCount.rows[0]!.count}`);
    console.log(`  Colleges     : ${collegeCount.rows[0]!.count}`);
    console.log(`  Departments  : ${deptCount.rows[0]!.count}`);
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
