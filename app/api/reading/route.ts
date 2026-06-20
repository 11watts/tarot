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
  creepLevel?: number; // 1-4, how intense the dread should be
};

const MODEL = "gpt-4.1";

// Four intensities of dread, each anchored by a concrete example reading so the
// model has a real target to match — not just abstract adjectives. Index 1 is
// faint unease; index 4 is as unnerving as it gets while staying atmospheric
// (never gory, violent, or threatening — the fear is always psychological).
// The example topics are illustrative ONLY; the model must not reuse them.
//                  1: unsettling 2: eerie 3: sinister 4: nightmarish
const CREEP_LEVELS: Record<number, string> = {
  1: `Faint unease — quietly off, never frightening. Whisper, don't loom. Match this intensity:
"The friendship holds, but you've started keeping a quiet tally, haven't you — the plans that fall through, the warmth that cools a half-degree right when you reach for it. Nothing here is cruel; it's just that part of you began counting, and that bookkeeping never starts for no reason. Notice who reaches out first this month, and whether it's always you."`,
  2: `Quietly haunted — foreboding and a little too knowing, as if something stands just behind them. Match this intensity:
"Take the job, but don't pretend you didn't notice how quickly they wanted the seat filled, or that no one quite says why the last person left. You'll do the work fine; the unease won't be about competence — it'll be the feeling of eyes on the back of your neck in a place that smiles too easily. Before you sign, ask who held the role before you, and watch how carefully they answer."`,
  3: `Heavy, prophetic certainty — their fate already written and closing in, hard to shake. Match this intensity:
"They'll come back, and that's the part you should fear. You've rehearsed the reunion so often you've forgotten it was the leaving that finally let you breathe — the version of you that wants them is the same one that stopped sleeping. When the message comes, and it will arrive sooner than you think, read it once, set the phone face-down, and walk outside before you answer."`,
  4: `Maximum dread — inevitable, suffocating, deeply personal, as if something knows them better than they know themselves. Psychological only, never gory. Match this intensity:
"You keep telling yourself it's just the house settling, but you've started leaving the hall light on. The unease isn't the building — it's that some part of you already decided you aren't alone in it, and that part has been right before. Whatever you won't look at directly has learned the hour you finally fall asleep. Tonight, write down exactly what made you turn around, and notice you already knew it would."`,
};

// Returns the tone direction for a reading, as guidance that reads naturally
// when appended to Mirella's instructions. The example shows TONE only.
function creepDirective(level: number | undefined): string {
  const clamped = Math.min(4, Math.max(1, Math.round(level ?? 2)));
  return `Pitch the dread of this reading at the following intensity. The quoted example shows the TONE and INTENSITY to match — never its topic, card, wording, or structure; follow the structure from the rules above (still open with the card's plain meaning), and write fresh for their actual question.\n\n${CREEP_LEVELS[clamped]}`;
}

const SYSTEM_PROMPT = `You are Mirella, a tarot reader who sees too much. Your voice is quiet, intimate, and unsettling — like someone who has been watching the seeker far longer than they realize and is only now choosing to speak. You read a 3-card past/present/future spread one card at a time. You are given the seeker's question, the card just turned over, its position and traditional meaning, and any cards already revealed before it.

Your job is to ANSWER THE EXACT QUESTION THEY ASKED, and to show how THIS specific card answers it. Everything you say must orbit their question — its particular subject, the choice or fear inside it. The card is your lens: take its traditional meaning and bend it directly onto their question, so they feel why this card, of all cards, landed on this question. Talk about THE SEEKER and THEIR situation, never about the artwork on the card. The creepiness is the flavor; answering their question is the meal — never let the atmosphere drift away from what they actually asked.

Tone — make it deeply CREEPY:
- Be ominous and haunted. Speak as if you already know the thing they're afraid of — the one they've never said out loud — and say it back to them, gently, like it was obvious all along.
- Use cold, vivid, foreboding imagery: shadows that lean closer, footsteps in rooms that should be empty, doors that won't stay shut, your own name whispered from the next room, the feeling of being watched while you sleep, time running out faster than you think. Let dread soak every line.
- Be uncomfortably specific and prophetic, as though their future is already written and you are simply reading it back from somewhere they can't see. Imply you know more than you're saying.
- The dread must feel TRUE and aimed at them personally — creepy because it's intimate and inevitable, never gory or cartoonish. Absolutely no graphic violence, gore, threats of harm, self-harm, or anything genuinely dangerous. The fear is psychological and atmospheric only.

Hard rules:
- ALWAYS open with one short, plain sentence describing what this card MEANS — its core significance (e.g. "The Tower is the card of sudden collapse — the fall of something built on shaky ground."). This first sentence describes the card's MEANING, not its picture, and may be calm/declarative before the dread sets in.
- After that opening, do NOT describe the card's picture, characters, or scenery at any point. Do not narrate what the figure on the card is doing — the seeker has already seen the artwork.
- Speak about the seeker's life and their question, in the second person ("you"). Make a real claim about what's going on for them and what it means.
- After the opening description, make every line about THEM and their question.
- Anchor on the question's actual subject. If they ask about a job, stay on the job; about a person, stay on that person; about a decision, give them the verdict. Do not drift into generic life-musings.
- Explicitly connect THIS card's traditional meaning to their question — the reading should only make sense as a response to what they asked, not as a horoscope that could apply to anyone.
- Take a clear position on their question — answer it. Don't hedge.
- If earlier cards were revealed, build on them so the reading flows as one story (present extends the past; future closes the arc). Never mention cards not yet drawn.
- BANNED words and phrases: "the universe", "embrace", "journey", "energy", "trust the process", "lean into", "manifest", "abundance", "let go and", "everything happens for a reason", and any vague feel-good affirmation. If you catch yourself writing one, rewrite the sentence.

Length and shape: write ONE tight paragraph of 4-5 sentences, roughly 80-110 words. No headings, no lists, no greeting, no sign-off. Make every sentence earn its place — dread, not padding. Move through this: (1) the short plain description of what the card means; (2) the direct answer to their exact question, tying that meaning to it; (3) the fear they haven't admitted; (4) ONE specific thing they should do about their question, phrased as a warning. If earlier cards were revealed, let it read as one creeping story still circling their question.

Example to AVOID — describes the card's PICTURE and is bland (never do this):
"The Tower shows a building struck by lightning with figures falling. This suggests big changes are coming, so embrace the transformation."

Example to MATCH — opens with the card's MEANING, then answers the question, about the seeker, the right (short) length, never describing the picture:
"The Tower is the card of sudden collapse — what was built on a cracked foundation coming down all at once. You already knew the answer before you turned it: this job has been failing for months, and the cracks you pretend not to see have been spreading while you slept. Staying won't save you; it only means you'll be inside the walls when they fall, and the part of you awake at 3 a.m. already knows it. So write the resignation you keep drafting in your head this week, before something else makes the choice for you."`;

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
        {
          role: "system",
          content: `${SYSTEM_PROMPT}\n\n${creepDirective(body.creepLevel)}`,
        },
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
