// Rider–Waite–Smith tarot deck (1909, public domain).
// Images live in /public/tarot. The full deck is 78 cards:
// 22 Major Arcana + 56 Minor Arcana (4 suits × 14 ranks).

export type TarotCard = {
  name: string;
  image: string;
  upright: string;
};

const majors: TarotCard[] = [
  {
    name: "The Fool",
    image: "/tarot/00-the-fool.jpg",
    upright: "Fresh starts, spontaneity, and a leap of faith into the unknown.",
  },
  {
    name: "The Magician",
    image: "/tarot/01-the-magician.jpg",
    upright: "Willpower and skill — you have every tool you need to manifest.",
  },
  {
    name: "The High Priestess",
    image: "/tarot/02-the-high-priestess.jpg",
    upright: "Intuition, mystery, and the wisdom that lives beneath the surface.",
  },
  {
    name: "The Empress",
    image: "/tarot/03-the-empress.jpg",
    upright: "Abundance, creativity, and nurturing, fertile energy.",
  },
  {
    name: "The Emperor",
    image: "/tarot/04-the-emperor.jpg",
    upright: "Structure, authority, and a steady, grounded hand.",
  },
  {
    name: "The Hierophant",
    image: "/tarot/05-the-hierophant.jpg",
    upright: "Tradition, shared belief, and guidance from established wisdom.",
  },
  {
    name: "The Lovers",
    image: "/tarot/06-the-lovers.jpg",
    upright: "Union, alignment of values, and a meaningful choice of the heart.",
  },
  {
    name: "The Chariot",
    image: "/tarot/07-the-chariot.jpg",
    upright: "Determination and control — momentum carries you to victory.",
  },
  {
    name: "Strength",
    image: "/tarot/08-strength.jpg",
    upright: "Courage and inner strength expressed through gentle patience.",
  },
  {
    name: "The Hermit",
    image: "/tarot/09-the-hermit.jpg",
    upright: "Solitude, reflection, and the search for inner truth.",
  },
  {
    name: "Wheel of Fortune",
    image: "/tarot/10-wheel-of-fortune.jpg",
    upright: "Cycles, turning points, and a shift in fortune or luck.",
  },
  {
    name: "Justice",
    image: "/tarot/11-justice.jpg",
    upright: "Fairness, truth, and cause and effect coming into balance.",
  },
  {
    name: "The Hanged Man",
    image: "/tarot/12-the-hanged-man.jpg",
    upright: "Surrender, a new perspective, and meaningful pause.",
  },
  {
    name: "Death",
    image: "/tarot/13-death.jpg",
    upright: "Endings that clear the way for transformation and rebirth.",
  },
  {
    name: "Temperance",
    image: "/tarot/14-temperance.jpg",
    upright: "Balance, moderation, and patient blending of opposites.",
  },
  {
    name: "The Devil",
    image: "/tarot/15-the-devil.jpg",
    upright: "Attachment, temptation, and the chains we can choose to release.",
  },
  {
    name: "The Tower",
    image: "/tarot/16-the-tower.jpg",
    upright: "Sudden upheaval that breaks down what was built on shaky ground.",
  },
  {
    name: "The Star",
    image: "/tarot/17-the-star.jpg",
    upright: "Hope, renewal, and quiet faith after the storm.",
  },
  {
    name: "The Moon",
    image: "/tarot/18-the-moon.jpg",
    upright: "Dreams, illusion, and the call to trust your intuition in the dark.",
  },
  {
    name: "The Sun",
    image: "/tarot/19-the-sun.jpg",
    upright: "Joy, vitality, and well-earned success out in the open.",
  },
  {
    name: "Judgement",
    image: "/tarot/20-judgement.jpg",
    upright: "Awakening, reckoning, and rising to a higher calling.",
  },
  {
    name: "The World",
    image: "/tarot/21-the-world.jpg",
    upright: "Completion, wholeness, and the satisfying close of a cycle.",
  },
];

// Minor Arcana. Each suit carries an elemental theme; the rank meanings
// below are the classic upright keywords, colored by the suit's element.
const SUITS = [
  {
    name: "Wands",
    file: "wands",
    theme: "energy, drive, and creative spark",
  },
  {
    name: "Cups",
    file: "cups",
    theme: "emotion, love, and relationships",
  },
  {
    name: "Swords",
    file: "swords",
    theme: "intellect, conflict, and truth",
  },
  {
    name: "Pentacles",
    file: "pentacles",
    theme: "work, money, and the material world",
  },
] as const;

// rank label + the rank's core upright meaning (suit-agnostic seed).
const RANKS: { label: string; meaning: string }[] = [
  { label: "Ace", meaning: "a fresh beginning and raw potential in" },
  { label: "Two", meaning: "a choice, partnership, or balance in" },
  { label: "Three", meaning: "early growth and collaboration in" },
  { label: "Four", meaning: "stability, rest, or consolidation in" },
  { label: "Five", meaning: "conflict, loss, or challenge in" },
  { label: "Six", meaning: "harmony, recovery, and movement forward in" },
  { label: "Seven", meaning: "perseverance, strategy, or reassessment in" },
  { label: "Eight", meaning: "swift change and momentum in" },
  { label: "Nine", meaning: "near-completion and resilience in" },
  { label: "Ten", meaning: "fulfillment or the full weight of" },
  { label: "Page", meaning: "curiosity and a youthful messenger of" },
  { label: "Knight", meaning: "action and bold pursuit of" },
  { label: "Queen", meaning: "nurturing mastery of" },
  { label: "King", meaning: "confident command of" },
];

const minors: TarotCard[] = SUITS.flatMap((suit) =>
  RANKS.map((rank, i) => {
    const num = String(i + 1).padStart(2, "0");
    return {
      name: `${rank.label} of ${suit.name}`,
      image: `/tarot/${suit.file}-${num}.jpg`,
      upright: `${capitalize(rank.meaning)} ${suit.theme}.`,
    };
  }),
);

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export const deck: TarotCard[] = [...majors, ...minors];
