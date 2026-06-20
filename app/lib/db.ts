import { neon } from "@neondatabase/serverless";

// Vercel's Neon integration injects the connection string. The native Neon
// integration uses DATABASE_URL; the older Vercel Postgres one uses
// POSTGRES_URL — accept either so it works however the DB was provisioned.
const connectionString =
  process.env.DATABASE_URL ?? process.env.POSTGRES_URL ?? "";

export type SavedReading = {
  sessionId: string;
  question: string;
  position: string;
  cardName: string;
  interpretation: string;
};

// Best-effort persistence: if no DB is configured (e.g. local dev without
// `vercel env pull`) or the insert fails, we log and move on rather than
// breaking the reading the user is watching stream in.
export async function saveReading(reading: SavedReading): Promise<void> {
  if (!connectionString) return;
  try {
    const sql = neon(connectionString);
    await sql`
      INSERT INTO readings (session_id, question, position, card_name, interpretation)
      VALUES (
        ${reading.sessionId},
        ${reading.question},
        ${reading.position},
        ${reading.cardName},
        ${reading.interpretation}
      )
    `;
  } catch (err) {
    console.error("Failed to save reading to the database", err);
  }
}
