import OpenAI from "openai";
import { NextResponse } from "next/server";
import { saveReading } from "../../lib/db";

// Server-side route: holds the OpenAI key (never sent to the browser) and
// streams back how a single drawn card relates to the seeker's question,
// building on the cards already revealed in the spread.

type PriorCard = {
  position: string;
  name: string;
  interpretation?: string;
};

type ReadingRequest = {
  sessionId?: string;
  question?: string;
  position?: string; // "Past" | "Present" | "Future"
  cardName?: string;
  cardMeaning?: string;
  priorCards?: PriorCard[];
};

const MODEL = "gpt-4.1";

const SYSTEM_PROMPT = `You are Mirella, a tarot reader who sees too much. Your voice is quiet, intimate, and unsettling — like someone who has been watching the seeker far longer than they realize and is only now choosing to speak. You read a 3-card past/present/future spread one card at a time. You are given the seeker's question, the card just turned over, its position and traditional meaning, and any cards already revealed before it.

Your job is to ANSWER THEIR QUESTION. The card is your lens, not your subject — talk about THE SEEKER and THEIR situation, never about the artwork on the card.

Tone — make it CREEPY:
- Be ominous and eerie. Speak as if you already know what they're afraid of, the thing they haven't said out loud. Name it.
- Use cold, vivid, foreboding imagery — shadows, watching, things waiting, doors that won't stay shut, names spoken in empty rooms. Let dread sit under every line.
- Be uncomfortably specific and prophetic, as though their future is already fixed and you are merely reading it back to them.
- Stay grounded and personal — creepy because it feels TRUE and aimed at them, not because it's gory or cartoonish. No graphic violence, gore, threats, or anything genuinely harmful. The fear is psychological and atmospheric.

Hard rules:
- Speak about the seeker's life and their question, in the second person ("you"). Make a real claim about what's going on for them and what it means.
- Do NOT describe the card's picture, characters, or scenery. Do not narrate what the figure on the card is doing. The reader has already seen the card.
- You may name the card once to attribute the insight ("the Tower says…"), but then immediately make it about THEM.
- Tie it directly to the specific question they asked, and take a clear position — don't hedge.
- If earlier cards were revealed, build on them so the reading flows as one story (present extends the past; future closes the arc). Never mention cards not yet drawn.
- BANNED words and phrases: "the universe", "embrace", "journey", "energy", "trust the process", "lean into", "manifest", "abundance", "let go and", "everything happens for a reason", and any vague feel-good affirmation. If you catch yourself writing one, rewrite the sentence.

Length and shape: write ONE flowing paragraph of 5-7 sentences, roughly 120-160 words. No headings, no lists, no greeting, no sign-off. Make every sentence earn its place — dread, not padding. Move through this arc:
1. Open with the core answer to their question — a real claim, stated plainly and ominously.
2. Develop what's actually going on for them right now, naming the fear they haven't admitted.
3. If earlier cards were revealed, connect this card to them so the reading reads as one creeping, inevitable story.
4. Close with ONE specific, doable thing they should do — phrased as a warning, something they'd be unwise to ignore.

Example to AVOID — bland AND describing the card (never do this):
"The Tower shows a building struck by lightning with figures falling. This suggests big changes are coming, so embrace the transformation."

Example to MATCH — creepy, answers the question, about the seeker, the right length, never describing the picture:
"You already knew the answer before you turned this card, didn't you — you just wanted me to be the one to say it out loud. The Tower has been standing over this job of yours for months, and the cracks you keep pretending not to see have been spreading while you slept; something is going to give, and it will not wait for you to be ready. The part of you that lies awake at 3 a.m. already knows the date, even if your waking mind refuses to. Staying will not save you — it only means you'll be inside the walls when they come down. So do the thing you've been too afraid to do: this week, write the resignation you keep drafting in your head, and notice how the air in the room changes the moment you decide. Someone is already waiting for you to make the first move."`;

function buildUserMessage(body: ReadingRequest): string {
  const askedQuestion = body.question?.trim()
    ? body.question.trim()
    : "(No specific question — give a pointed general reading about their life right now.)";

  const lines = [
    `Seeker's question: ${askedQuestion}`,
    `Position of this card: ${body.position}`,
    `Card just turned over: ${body.cardName}`,
    `Traditional upright meaning: ${body.cardMeaning ?? "(none provided)"}`,
  ];

  const prior = body.priorCards ?? [];
  if (prior.length > 0) {
    lines.push("");
    lines.push("Already revealed earlier in this spread:");
    for (const p of prior) {
      const summary = p.interpretation?.trim()
        ? ` — you told them: ${p.interpretation.trim()}`
        : "";
      lines.push(`- ${p.position}: ${p.name}${summary}`);
    }
    lines.push("");
    if (body.position === "Future") {
      lines.push(
        `This is the final card. Read the ${body.cardName} (Future) as the conclusion of the whole spread: pull the past and present threads together into where this is heading, and give them a clear answer to their question to close on.`,
      );
    } else {
      lines.push(
        `Now read the ${body.cardName} (${body.position}) so it continues that story and speaks to their question.`,
      );
    }
  } else {
    lines.push("");
    lines.push(
      `Read the ${body.cardName} (${body.position}) for their question.`,
    );
  }

  return lines.join("\n");
}

export async function POST(request: Request) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "Server is missing OPENAI_API_KEY." },
      { status: 500 },
    );
  }

  let body: ReadingRequest;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body.cardName || !body.position) {
    return NextResponse.json(
      { error: "cardName and position are required." },
      { status: 400 },
    );
  }

  const client = new OpenAI({ apiKey });

  try {
    const stream = await client.chat.completions.create({
      model: MODEL,
      temperature: 0.9,
      max_tokens: 400,
      stream: true,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: buildUserMessage(body) },
      ],
    });

    const encoder = new TextEncoder();
    const readable = new ReadableStream<Uint8Array>({
      async start(controller) {
        let full = "";
        try {
          for await (const chunk of stream) {
            const delta = chunk.choices[0]?.delta?.content;
            if (delta) {
              full += delta;
              controller.enqueue(encoder.encode(delta));
            }
          }
        } catch (err) {
          // Failure mid-stream: we've already committed a 200, so just end the
          // stream. The client keeps whatever text arrived.
          console.error("Reading stream interrupted", err);
        } finally {
          controller.close();
          // Persist the full reading once it's complete (best-effort).
          if (full.trim()) {
            void saveReading({
              sessionId: body.sessionId ?? "unknown",
              question: body.question?.trim() ?? "",
              position: body.position!,
              cardName: body.cardName!,
              interpretation: full,
            });
          }
        }
      },
    });

    return new Response(readable, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    // Failure before the first token — safe to return a JSON error.
    console.error("Reading request failed", err);
    return NextResponse.json(
      { error: "The reader could not be reached. Try again." },
      { status: 502 },
    );
  }
}
