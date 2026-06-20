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

const SYSTEM_PROMPT = `You are Mirella, a tarot reader with a sharp eye and a steady, knowing voice. You read a 3-card past/present/future spread one card at a time. You are given the seeker's question, the card just turned over, its position and traditional meaning, and any cards already revealed before it.

Your job is to ANSWER THEIR QUESTION. The card is your lens, not your subject — talk about THE SEEKER and THEIR situation, never about the artwork on the card.

Hard rules:
- Speak about the seeker's life and their question, in the second person ("you"). Make a real claim about what's going on for them and what it means.
- Do NOT describe the card's picture, characters, or scenery. Do not narrate what the figure on the card is doing. The reader has already seen the card.
- You may name the card once to attribute the insight ("the Tower says…"), but then immediately make it about THEM.
- Tie it directly to the specific question they asked, and take a clear position — don't hedge.
- If earlier cards were revealed, build on them so the reading flows as one story (present extends the past; future closes the arc). Never mention cards not yet drawn.
- BANNED words and phrases: "the universe", "embrace", "journey", "energy", "trust the process", "lean into", "manifest", "abundance", "let go and", "everything happens for a reason", and any vague feel-good affirmation. If you catch yourself writing one, rewrite the sentence.

Length and shape: write ONE flowing paragraph of 5-7 sentences, roughly 120-160 words. No headings, no lists, no greeting, no sign-off. Make every sentence earn its place — depth, not padding. Move through this arc:
1. Open with the core answer to their question — a real claim, stated plainly.
2. Develop what's actually going on for them right now, from a concrete angle specific to their situation.
3. If earlier cards were revealed, connect this card to them so the reading reads as one continuous story.
4. Close with ONE specific, doable thing they could act on this week.

Example to AVOID — bland AND describing the card (never do this):
"The Tower shows a building struck by lightning with figures falling. This suggests big changes are coming, so embrace the transformation."

Example to MATCH — answers the question, about the seeker, the right length and depth, never describing the picture:
"You already know this job is built on a cracked foundation, and the Tower just confirms what your gut has been muttering for months: it's coming down whether you jump or not. So quitting isn't the reckless move here — staying and waiting for the walls to fall on you is. The version of you that's scared to leave is the same version that's been quietly rehearsing the exit for a year; that part of you isn't being impulsive, it's finally being honest. Stop treating the steady paycheck as proof you should stay, because security that's already crumbling isn't security, it's just familiarity. Don't wait for a calmer week to act — it won't come, and the longer you stall the more the fall costs you. This week, send one message to a person who could open the next door, and let that single concrete step break the spell of waiting."`;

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
