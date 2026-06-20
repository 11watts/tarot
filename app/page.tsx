"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { deck, type TarotCard } from "./deck";
import {
  getMutedServerSnapshot,
  getMutedSnapshot,
  loadMutedPreference,
  playFlip,
  playShuffle,
  setSoundMuted,
  subscribeMuted,
} from "./lib/sounds";

const POSITIONS = ["Past", "Present", "Future"] as const;

// Animation timing (ms). Kept here so the deal/settle logic and the CSS agree.
const DEAL_DURATION = 850;
const DEAL_STAGGER = 260;

function shuffle<T>(items: T[]) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function dealSpread() {
  return shuffle(deck).slice(0, 3);
}

type Phase = "idle" | "dealing" | "dealt";

// Where each dealt card appears to fly in from (relative to its final slot).
const DEAL_ORIGINS = [
  { x: "-45vw", y: "-10vh", rot: "-20deg" },
  { x: "0vw", y: "-22vh", rot: "6deg" },
  { x: "45vw", y: "-10vh", rot: "20deg" },
];

function CardBack({ className = "" }: { className?: string }) {
  return (
    <div
      className={`flex h-full w-full items-center justify-center bg-gradient-to-br from-indigo-900 via-violet-900 to-slate-900 ${className}`}
    >
      <div className="flex h-[78%] w-[82%] items-center justify-center rounded-2xl border border-amber-300/40 bg-[radial-gradient(circle_at_center,_rgba(251,191,36,0.18),_transparent_70%)]">
        <span className="text-3xl text-amber-200/90">✦</span>
      </div>
    </div>
  );
}

type Reading = { status: "idle" | "loading" | "done" | "error"; text: string };

const EMPTY_READINGS: Reading[] = [
  { status: "idle", text: "" },
  { status: "idle", text: "" },
  { status: "idle", text: "" },
];

export default function Home() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [spread, setSpread] = useState<TarotCard[]>([]);
  const [revealed, setRevealed] = useState<boolean[]>([false, false, false]);
  const [question, setQuestion] = useState("");
  const [readings, setReadings] = useState<Reading[]>(EMPTY_READINGS);
  const muted = useSyncExternalStore(
    subscribeMuted,
    getMutedSnapshot,
    getMutedServerSnapshot,
  );
  const settleTimer = useRef<number | null>(null);
  // One id per spread, so the three saved card rows group into one reading.
  const sessionId = useRef<string>("");
  // Random dread level (1-4) chosen per spread; shared by all three cards.
  const creepLevel = useRef<number>(2);

  useEffect(() => {
    return () => {
      if (settleTimer.current) window.clearTimeout(settleTimer.current);
    };
  }, []);

  // Restore the saved sound preference once on mount (updates the store).
  useEffect(() => {
    loadMutedPreference();
  }, []);

  const toggleMuted = () => setSoundMuted(!muted);

  const revealedCount = revealed.filter(Boolean).length;
  // A card's reading is still streaming in — block the next reveal until done.
  const isStreaming = readings.some((r) => r.status === "loading");
  // Only the next card in sequence may be revealed.
  const nextRevealIndex = revealed.findIndex((r) => !r);
  const activeIndex = useMemo(() => {
    for (let i = revealed.length - 1; i >= 0; i -= 1) {
      if (revealed[i]) return i;
    }
    return -1;
  }, [revealed]);
  const activeCard = activeIndex >= 0 ? spread[activeIndex] : null;

  const dealSpreadCards = () => {
    if (settleTimer.current) window.clearTimeout(settleTimer.current);
    playShuffle();
    sessionId.current = crypto.randomUUID();
    creepLevel.current = 1 + Math.floor(Math.random() * 4);
    setSpread(dealSpread());
    setRevealed([false, false, false]);
    setReadings(EMPTY_READINGS);
    setPhase("dealing");
    const total = DEAL_DURATION + DEAL_STAGGER * 2;
    settleTimer.current = window.setTimeout(() => setPhase("dealt"), total);
  };

  // Ask OpenAI how this card relates to the seeker's question, streaming the
  // reply in token-by-token and feeding it the cards already revealed so the
  // reading reads as one continuous story.
  const fetchReading = async (index: number, card: TarotCard) => {
    // Cards turned over before this one (reveal is sequential, so 0..index-1).
    const priorCards = spread.slice(0, index).map((c, i) => ({
      position: POSITIONS[i],
      name: c.name,
      interpretation: readings[i]?.text || undefined,
    }));

    setReadings((prev) => {
      const next = [...prev];
      next[index] = { status: "loading", text: "" };
      return next;
    });

    try {
      const res = await fetch("/api/reading", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: sessionId.current,
          question,
          position: POSITIONS[index],
          cardName: card.name,
          cardMeaning: card.upright,
          priorCards,
          creepLevel: creepLevel.current,
        }),
      });

      if (!res.ok || !res.body) {
        throw new Error("Request failed");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let text = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
        setReadings((prev) => {
          const next = [...prev];
          next[index] = { status: "loading", text };
          return next;
        });
      }

      setReadings((prev) => {
        const next = [...prev];
        next[index] = { status: "done", text };
        return next;
      });
    } catch {
      setReadings((prev) => {
        const next = [...prev];
        next[index] = {
          status: "error",
          text: "The reader could not be reached. Showing the traditional meaning instead.",
        };
        return next;
      });
    }
  };

  // Reveal one at a time: only the next sequential card can be turned over.
  const revealCard = (index: number) => {
    if (phase !== "dealt" || index !== nextRevealIndex || isStreaming) return;
    playFlip();
    setRevealed((prev) => {
      const next = [...prev];
      next[index] = true;
      return next;
    });
    void fetchReading(index, spread[index]);
  };

  const revealNext = () => {
    if (nextRevealIndex !== -1) revealCard(nextRevealIndex);
  };

  const reset = () => {
    if (settleTimer.current) window.clearTimeout(settleTimer.current);
    setPhase("idle");
    setSpread([]);
    setRevealed([false, false, false]);
    setReadings(EMPTY_READINGS);
  };

  const activeReading = activeIndex >= 0 ? readings[activeIndex] : null;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-gradient-to-br from-indigo-950 via-slate-950 to-violet-950 px-8 py-5 text-slate-100">
      <button
        onClick={toggleMuted}
        aria-label={muted ? "Unmute sound effects" : "Mute sound effects"}
        title={muted ? "Sound off" : "Sound on"}
        className="fixed right-4 top-4 z-20 flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-slate-900/60 text-base backdrop-blur transition hover:bg-white/10"
      >
        {muted ? "🔇" : "🔊"}
      </button>
      {phase === "idle" ? (
        <IdleView
          question={question}
          setQuestion={setQuestion}
          onDeal={dealSpreadCards}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-4 pt-4">
          {question.trim() && (
            <p className="shrink-0 text-center text-sm italic text-slate-300">
              &ldquo;{question.trim()}&rdquo;
            </p>
          )}

          {/* Cards sit at a fixed, smaller size so the reading gets the room */}
          <section className="grid shrink-0 grid-cols-3 gap-5">
            {spread.map((card, index) => (
              <SpreadCard
                key={`${card.name}-${index}`}
                card={card}
                index={index}
                phase={phase}
                revealed={revealed[index]}
                isNext={index === nextRevealIndex}
                locked={isStreaming}
                onReveal={() => revealCard(index)}
              />
            ))}
          </section>

          {/* Reading + controls take the remaining (larger) space */}
          <section className="grid min-h-0 flex-1 grid-cols-[1.5fr_1fr] gap-5">
            <div className="flex min-h-0 flex-col rounded-2xl border border-white/10 bg-slate-900/60 p-4 backdrop-blur">
              <div className="flex shrink-0 items-baseline justify-between">
                <h2 className="text-lg font-semibold">
                  {activeCard ? activeCard.name : "Card insight"}
                </h2>
                {activeCard && (
                  <span className="text-[0.6rem] uppercase tracking-[0.22em] text-amber-300/80">
                    {POSITIONS[activeIndex]}
                  </span>
                )}
              </div>
              <p className="mt-2 min-h-0 flex-1 overflow-y-auto text-base leading-7 text-slate-300">
                {!activeCard
                  ? "Turn the first card to begin your reading."
                  : activeReading?.text
                    ? activeReading.text
                    : activeReading?.status === "error"
                      ? "The reader could not be reached. Try again."
                      : "Consulting the cards…"}
                {activeReading?.status === "loading" && activeReading.text && (
                  <span className="ml-0.5 inline-block animate-pulse">▌</span>
                )}
              </p>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                onClick={revealNext}
                disabled={phase !== "dealt" || revealedCount >= 3 || isStreaming}
                className="inline-flex items-center justify-center rounded-full bg-amber-300 px-4 py-2 text-xs font-semibold text-slate-900 transition hover:bg-amber-200 disabled:cursor-not-allowed disabled:bg-slate-600 disabled:text-slate-400"
              >
                {isStreaming
                  ? "Reading…"
                  : revealedCount < 3
                    ? `Reveal Card ${revealedCount + 1}`
                    : "All cards revealed"}
              </button>
              <button
                onClick={reset}
                className="inline-flex items-center justify-center rounded-full border border-white/20 px-4 py-2 text-xs font-semibold text-slate-100 transition hover:bg-white/10"
              >
                New question
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function IdleView({
  question,
  setQuestion,
  onDeal,
}: {
  question: string;
  setQuestion: (v: string) => void;
  onDeal: () => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-6">
      <div className="w-full max-w-xl space-y-3 text-center">
        <label
          htmlFor="question"
          className="block text-sm uppercase tracking-[0.25em] text-slate-300"
        >
          Ask the cards a question
        </label>
        <textarea
          id="question"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          rows={2}
          placeholder="What should I focus on right now?"
          className="w-full resize-none rounded-2xl border border-white/15 bg-slate-900/60 px-4 py-3 text-center text-base text-slate-100 outline-none backdrop-blur placeholder:text-slate-500 focus:border-amber-300/60"
        />
      </div>

      {/* The deck to draw from */}
      <button
        onClick={onDeal}
        aria-label="Shuffle and deal three cards"
        className="group relative h-[230px] w-[155px] cursor-pointer outline-none"
      >
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="absolute inset-0 overflow-hidden rounded-2xl border border-white/10 shadow-2xl shadow-black/50"
            style={{
              transform: `translate(${i * 3}px, ${i * 3}px) rotate(${
                (i - 1.5) * 1.5
              }deg)`,
              zIndex: i,
            }}
          >
            <CardBack />
          </div>
        ))}
        <div
          className="absolute inset-0 animate-deck-float overflow-hidden rounded-2xl border border-amber-300/30 shadow-2xl shadow-black/50 transition group-hover:-translate-y-2 group-hover:shadow-amber-300/20"
          style={{ zIndex: 10 }}
        >
          <CardBack />
        </div>
      </button>

      <button
        onClick={onDeal}
        className="inline-flex items-center justify-center rounded-full bg-amber-300 px-6 py-2.5 text-xs font-semibold text-slate-900 transition hover:bg-amber-200"
      >
        Shuffle &amp; deal
      </button>
    </div>
  );
}

function SpreadCard({
  card,
  index,
  phase,
  revealed,
  isNext,
  locked,
  onReveal,
}: {
  card: TarotCard;
  index: number;
  phase: Phase;
  revealed: boolean;
  isNext: boolean;
  locked: boolean;
  onReveal: () => void;
}) {
  const origin = DEAL_ORIGINS[index] ?? DEAL_ORIGINS[0];
  // Only the next sequential card is interactive while dealt — and not while a
  // previous card's reading is still streaming in.
  const canReveal = phase === "dealt" && isNext && !revealed && !locked;

  return (
    <div className="flex min-h-0 flex-col gap-2">
      <div className="flex shrink-0 items-center justify-center text-[0.6rem] uppercase tracking-[0.18em] text-slate-400">
        <span>{POSITIONS[index]}</span>
      </div>

      {/* Fixed-height card (smaller, to leave room for the reading). */}
      <div className="flex items-center justify-center">
        <div
          className={`${
            phase === "dealing" ? "animate-deal-in " : ""
          }h-[34dvh] max-w-full aspect-[1117/1919]`}
          style={
            phase === "dealing"
              ? ({
                  "--deal-x": origin.x,
                  "--deal-y": origin.y,
                  "--deal-rot": origin.rot,
                  "--deal-delay": `${index * DEAL_STAGGER}ms`,
                  "--deal-duration": `${DEAL_DURATION}ms`,
                } as React.CSSProperties)
              : undefined
          }
        >
          <button
            onClick={onReveal}
            disabled={!canReveal}
            aria-label={revealed ? card.name : `Reveal card ${index + 1}`}
            className={`flip-card relative h-full w-full rounded-2xl outline-none ${
              canReveal ? "cursor-pointer" : "cursor-default"
            } ${canReveal ? "ring-2 ring-amber-300/70 ring-offset-2 ring-offset-slate-950" : ""}`}
          >
            <div className={`flip-inner ${revealed ? "is-revealed" : ""}`}>
              <div className="flip-face border border-white/10 shadow-xl shadow-black/40">
                <CardBack />
              </div>
              <div className="flip-face flip-face--back border border-amber-300/20 bg-slate-900 shadow-xl shadow-black/40">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={card.image}
                  alt={card.name}
                  className="h-full w-full object-cover"
                />
              </div>
            </div>
          </button>
        </div>
      </div>

      <p className="shrink-0 text-center text-xs">
        {revealed ? (
          <span className="font-semibold text-amber-200">{card.name}</span>
        ) : (
          <span className="text-slate-400">
            {phase !== "dealt"
              ? "Dealing…"
              : isNext
                ? locked
                  ? "Wait…"
                  : "Tap to reveal"
                : "Locked"}
          </span>
        )}
      </p>
    </div>
  );
}
