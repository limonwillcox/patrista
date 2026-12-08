import { describe, expect, it } from "vitest";
import {
  discoverEnglishWorkSpecs,
  extractSchaffNotes,
  parasAndNotesFromBlock,
  parseEnglishWork,
  stripEditorialSections,
  stripLetterHeadnotes,
  isLetterSalutation,
  type EnglishWorkSpec
} from "../server/englishWorks";
import { join } from "path";

const ROOT = join(import.meta.dirname, "..");

describe("stripEditorialSections", () => {
  it("drops Introductory Notice until the next chapter heading", () => {
    const raw = [
      "THE TEACHING.",
      "",
      "  Introductory Notice",
      "",
      "   Schaff says many things about Bryennios.",
      "     __________________________________________________________________",
      "",
      "  Chapter I.--The Two Ways.",
      "",
      "   There are two ways, one of life and one of death."
    ].join("\n");
    const out = stripEditorialSections(raw);
    expect(out).not.toMatch(/Introductory Notice/i);
    expect(out).not.toMatch(/Bryennios/);
    expect(out).not.toMatch(/_{5,}/);
    expect(out).toMatch(/Chapter I/);
    expect(out).toMatch(/two ways/i);
  });

  it("drops Elucidations at the end of a block", () => {
    const raw = [
      "   Father text remains.",
      "",
      "  Elucidations.",
      "",
      "   [1] Editor talks about the treatise."
    ].join("\n");
    const out = stripEditorialSections(raw);
    expect(out).toMatch(/Father text remains/);
    expect(out).not.toMatch(/Elucidations/i);
    expect(out).not.toMatch(/Editor talks/);
  });

  it("does not resume Elucidations at the next Book of a glued-on work", () => {
    const raw = [
      "   Then shall the world see the Lord coming upon the clouds of heaven.",
      "",
      "  Elucidations.",
      "",
      "   (Thus baptize ye.)",
      "",
      "  Book I.",
      "",
      "   Concerning the Laity."
    ].join("\n");
    const out = stripEditorialSections(raw);
    expect(out).toMatch(/clouds of heaven/);
    expect(out).not.toMatch(/Elucidations/i);
    expect(out).not.toMatch(/Concerning the Laity/);
    expect(out).not.toMatch(/Book I/);
  });
});

describe("extractSchaffNotes", () => {
  it("moves matched footnote bodies into footnotes and strips markers", () => {
    const paras = [
      'Reason directs those who are truly pious to honour only what is true, declining traditional opinions, [1768] if these be worthless.',
      '[1768] Literally, "the opinions of the ancients."',
      "Next father paragraph with no note."
    ];
    const { paras: cleaned, footnotes } = extractSchaffNotes(paras);
    expect(cleaned).toHaveLength(2);
    expect(cleaned[0]).not.toMatch(/\[1768\]/);
    expect(cleaned[0]).toMatch(/traditional opinions,/);
    expect(cleaned[1]).toBe("Next father paragraph with no note.");
    expect(footnotes).toEqual([
      { n: "1768", text: 'Literally, "the opinions of the ancients."', para: 0 }
    ]);
  });

  it("discards orphan footnote bodies and strips unmatched markers", () => {
    const paras = [
      "A line with a ghost marker [9999] in it.",
      "[8888] Orphan body with no marker in the unit."
    ];
    const { paras: cleaned, footnotes } = extractSchaffNotes(paras);
    expect(footnotes).toEqual([]);
    expect(cleaned).toEqual(["A line with a ghost marker in it."]);
  });

  it("does not treat chapter-title remnants as footnote bodies", () => {
    const paras = [
      "[2389] --The Second Commandment: Gross Sin Forbidden.",
      "Thou shalt not commit murder."
    ];
    const { paras: cleaned, footnotes } = extractSchaffNotes(paras);
    expect(footnotes).toEqual([]);
    expect(cleaned[0]).toMatch(/Second Commandment/);
  });
});

/**
 * Schaff prints a verse quotation on its own indented line, with blank lines around it.
 * Splitting on those blanks left the line as its own tiny "section" (issue 320: Jerome, Letters, I.10).
 */
describe("verse lines that blank lines split off a numbered section", () => {
  it("joins Letter I section 10's Virgil line with the prose around it", () => {
    const block = [
      "   10. Now at length the populace rise in arms to defend the woman. The",
      "   officer bursts from among his men, and",
      "",
      "   Staining his hoary hair with soiling dust, [10]",
      "",
      '   exclaims: "What! citizens, do you mean to seek my life?"',
      "",
      "   [10] Virg. Aen. xii. 611.",
      "",
      "   11. Accordingly a new sword is fetched."
    ].join("\n");
    const { paras, footnotes } = parasAndNotesFromBlock(block);
    expect(paras.filter((p) => /Staining his hoary hair/.test(p))).toHaveLength(1);
    expect(paras.some((p) => /^Staining his hoary hair/.test(p))).toBe(false);
    const ten = paras.find((p) => p.startsWith("10."));
    expect(ten).toContain("Staining his hoary hair with soiling dust,");
    expect(ten).toContain("exclaims:");
    expect(paras.find((p) => p.startsWith("11."))).toBe("11. Accordingly a new sword is fetched.");
    expect(footnotes).toEqual([{ n: "10", text: "Virg. Aen. xii. 611.", para: paras.indexOf(ten!) }]);
  });

  it("joins Letter I section 15's couplet with the unfinished sentence before it", () => {
    const block = [
      "   or of sparing them in their discomfiture? But",
      "",
      "   Such topics I must leave to other bards,",
      "",
      "   Shut out by envious straits of time and space. [18]",
      "",
      "   I am satisfied now to record the conclusion of my tale.",
      "",
      "   [18] Virg. G. iv. 147."
    ].join("\n");
    const { paras } = parasAndNotesFromBlock(block);
    expect(paras.some((p) => /^Such topics I must leave/.test(p))).toBe(false);
    expect(paras[0]).toContain("But Such topics I must leave to other bards,");
    expect(paras[0]).toContain("Shut out by envious straits of time and space.");
    expect(paras[1]).toBe("I am satisfied now to record the conclusion of my tale.");
  });

  it("does not glue a finished numbered section to the next", () => {
    const block = [
      "   10. The populace rise in arms to defend the woman.",
      "",
      "   11. Accordingly a new sword is fetched."
    ].join("\n");
    const { paras } = parasAndNotesFromBlock(block);
    expect(paras).toEqual([
      "10. The populace rise in arms to defend the woman.",
      "11. Accordingly a new sword is fetched."
    ]);
  });

  it("joins a short verse after an unfinished sentence that has no comma or and", () => {
    const block = [
      "   But in the words of the pagan poet, for her",
      "",
      "   There is no safety that I do not fear. [110]",
      "",
      "   You know yourselves how slippery is the path of youth.",
      "",
      "   [110] Virgil."
    ].join("\n");
    const { paras } = parasAndNotesFromBlock(block);
    expect(paras.some((p) => /^There is no safety/.test(p))).toBe(false);
    expect(paras[0]).toContain("for her There is no safety that I do not fear.");
    expect(paras[1]).toMatch(/^You know yourselves/);
  });

  it("does not glue wrapped title lines that dropParas will remove", () => {
    const block = [
      "   OR,",
      "",
      "   PROLOGUE TO THE CATECHETICAL LECTURES OF OUR HOLY FATHER,",
      "",
      "   CYRIL, ARCHBISHOP OF JERUSALEM.",
      "",
      "   1. Already there is an odour of blessedness upon you."
    ].join("\n");
    const { paras } = parasAndNotesFromBlock(block);
    expect(paras[0]).toBe("OR,");
    expect(paras.at(-1)).toBe("1. Already there is an odour of blessedness upon you.");
  });
});

describe("stripLetterHeadnotes", () => {
  it("drops an NPNF synopsis before the numbered letter and remaps notes", () => {
    const { paras, footnotes } = stripLetterHeadnotes(
      [
        "Not only the first of the letters but probably the earliest extant composition of Jerome (c. 370 a.d.). Innocent, to whom it is addressed, was one of the little band of enthusiasts whom Jerome gathered round him in Aquileia.",
        "1. You have frequently asked me, dearest Innocent, not to pass over in silence the marvellous event.",
        "2. What, then, must I do?"
      ],
      [{ n: "2", text: "Virg. A. iii. 193.", para: 1 }]
    );
    expect(paras[0]).toMatch(/^1\. You have frequently asked me/);
    expect(paras.join(" ")).not.toMatch(/little band of enthusiasts/);
    expect(footnotes).toEqual([{ n: "2", text: "Virg. A. iii. 193.", para: 0 }]);
  });

  it("keeps a unit that is only the editor's précis", () => {
    const only = ["A letter from Damasus to Jerome, in which he asks for an explanation of the word \"Hosanna\" (a.d. 383)."];
    const { paras } = stripLetterHeadnotes(only);
    expect(paras).toEqual(only);
  });

  it("does not drop Augustine's greeting after a date", () => {
    const { paras } = stripLetterHeadnotes([
      "(a.d. 386.) To Hermogenianus Augustin Sends Greeting.",
      "1. I would not presume."
    ]);
    expect(paras[0]).toMatch(/Sends Greeting/);
  });

  it("drops a third-person addressee synopsis that sits before numbered section 1", () => {
    const { paras } = stripLetterHeadnotes([
      "Heliodorus, originally a soldier, but now a presbyter of the Church, had accompanied Jerome to the East.",
      "The letter was written in the first bitterness of separation. The date is 373 or 374 a.d.",
      "1. So conscious are you of the affection which exists between us that you cannot but recognize the love."
    ]);
    expect(paras).toHaveLength(1);
    expect(paras[0]).toMatch(/^1\. So conscious are you/);
    expect(paras.join(" ")).not.toMatch(/originally a soldier/);
  });

  it("splits a fused editor prefix from numbered section 1", () => {
    const { paras } = stripLetterHeadnotes([
      'At Marcella\'s request Jerome explains to her what is "the sin against the Holy Ghost." Written at Rome in 385 a.d. 1. The question you send is short and the answer is clear.'
    ]);
    expect(paras[0]).toMatch(/^1\. The question you send/);
    expect(paras.join(" ")).not.toMatch(/At Marcella's request/);
  });

  it("keeps a Jerome salutation fused with section 1", () => {
    const { paras } = stripLetterHeadnotes([
      "Jerome to the brothers Pammachius and Oceanus, with all good wishes. 1. The sheets that you send me cover me at once with compliments."
    ]);
    expect(paras[0]).toMatch(/^Jerome to the brothers/);
    expect(paras[0]).toMatch(/1\. The sheets/);
  });

  it("keeps Basil's addressee line fused with section 1", () => {
    const { paras } = stripLetterHeadnotes([
      "To Candidianus. 1. When I took your letter into my hand, I underwent an experience worth telling."
    ]);
    expect(paras[0]).toMatch(/^To Candidianus/);
  });

  it("keeps an unnumbered letter that opens on Jerome's own words", () => {
    const { paras } = stripLetterHeadnotes([
      "The comic poet Turpilius says of the exchange of letters that it alone makes the absent present."
    ]);
    expect(paras[0]).toMatch(/comic poet Turpilius/);
  });

  it("drops a one-line editor blurb before an unnumbered Jerome letter", () => {
    const { paras } = stripLetterHeadnotes([
      "A bantering letter to an indifferent correspondent. Of the same date as the preceding.",
      "Heliodorus, who is so dear to us both, and who loves you with an affection no less deep than my own, may have given you a faithful account of my feelings towards you."
    ]);
    expect(paras[0]).toMatch(/^Heliodorus, who is so dear/);
    expect(paras.join(" ")).not.toMatch(/bantering letter/);
  });
});

describe("parseEnglishWork cleanup integration", () => {
  it("extracts Justin First Apology footnotes and drops decorative rules", () => {
    const spec: EnglishWorkSpec = {
      id: "first-apology",
      author: "justin",
      title: "The First Apology",
      short: "1 Apol.",
      series: "ANF",
      path: "Fathers/English/Justin_English/The First Apology.txt",
      chunk: "chapter"
    };
    const { passages } = parseEnglishWork(spec, ROOT);
    expect(passages.length).toBeGreaterThan(5);
    const joined = passages.flatMap((p) => p.versions.schaff || []).join("\n");
    expect(joined).not.toMatch(/_{5,}/);
    expect(joined).not.toMatch(/^\s*\[\d+\]\s+Literally/m);

    const withNotes = passages.find((p) => (p.footnotes || []).some((f) => f.n === "1768"));
    expect(withNotes).toBeTruthy();
    const note = withNotes!.footnotes.find((f) => f.n === "1768")!;
    expect(note.text).toMatch(/opinions of the ancients/i);
    const para = (withNotes!.versions.schaff || [])[note.para] || "";
    expect(para).not.toMatch(/\[1768\]/);
    expect(para).toMatch(/traditional opinions/i);
  }, 60_000);

  it("does not open Didache on Schaff Introductory Notice", () => {
    const spec: EnglishWorkSpec = {
      id: "didache",
      author: "didache",
      title: "Didache",
      short: "Didache",
      series: "ANF",
      path: "Fathers/English/Didache_English/Teaching of the Twelve Apostles.txt",
      chunk: "chapter",
      expectUnits: 16,
      endAt: /^\s*Elucidations\.?\s*$/im
    };
    const { passages } = parseEnglishWork(spec, ROOT);
    expect(passages.length).toBeGreaterThan(3);
    const opening = passages
      .slice(0, 3)
      .flatMap((p) => p.versions.schaff || [])
      .join(" ");
    expect(opening).not.toMatch(/Bryennios/i);
    expect(opening).not.toMatch(/Introductory Notice/i);
    expect(opening).toMatch(/two ways|way of life|first commandment/i);
  }, 60_000);

  it("Word-Check: Hermas drops Coxe intro and opens on the Visions", () => {
    const spec = discoverEnglishWorkSpecs(ROOT).find((s) => s.id === "pastor-of-hermas");
    const { passages } = parseEnglishWork(spec!, ROOT);
    expect(passages).toHaveLength(3);
    const opening = (passages[0]!.versions.schaff || []).join(" ");
    expect(opening).not.toMatch(/Muratorian Canon/i);
    expect(opening).not.toMatch(/Introductory Note/i);
    expect(opening).toMatch(/Rhode|Tiber|Hermas/i);
  }, 60_000);

  it("Word-Check: Martyrdom of Justin is 5 chapters and does not swallow Irenaeus", () => {
    const spec = discoverEnglishWorkSpecs(ROOT).find((s) => s.id === "martyrdom-of-justin");
    const { passages } = parseEnglishWork(spec!, ROOT);
    expect(passages).toHaveLength(5);
    const body = passages.flatMap((p) => p.versions.schaff || []).join("\n");
    expect(body).not.toMatch(/Against Heresies/i);
    expect(body).toMatch(/Rusticus/i);
  }, 60_000);

  it("Word-Check: Clementine Homilies open on Homily I, not the editor's edition history", () => {
    const spec = discoverEnglishWorkSpecs(ROOT).find((s) => s.id === "clementine-homilies");
    const { passages } = parseEnglishWork(spec!, ROOT);
    expect(passages.length).toBeGreaterThan(10);
    const opening = (passages[0]!.versions.schaff || []).join(" ");
    expect(opening).not.toMatch(/Cotelerius/i);
    expect(opening).toMatch(/Clement/i);
  }, 60_000);

  it("Word-Check: Justin First Apology does not trail into the Second via CCEL slug", () => {
    const spec = discoverEnglishWorkSpecs(ROOT).find((s) => s.id === "first-apology");
    const { passages } = parseEnglishWork(spec!, ROOT);
    const body = passages.flatMap((p) => p.versions.schaff || []).join("\n");
    expect(body).not.toMatch(/ccel\.org/i);
    expect(body).not.toMatch(/second_apology/i);
    expect(body).toMatch(/Antoninus|Marcus Aurelius|Christians/i);
  }, 60_000);

  it("Word-Check: Apostolic extracts do not swallow the next Father's intro", () => {
    const cases = [
      ["epistle-of-barnabas", /Papias|Fragments of Papias/i, /Amen|children of love/i],
      ["first-epistle-of-clement", /Mathetes|Diognetus/i, /Clement|grace/i],
      ["epistle-to-diognetus", /Polycarp/i, /Amen|Diognetus/i]
    ] as const;
    for (const [id, extra, keep] of cases) {
      const spec = discoverEnglishWorkSpecs(ROOT).find((s) => s.id === id);
      expect(spec, id).toBeTruthy();
      const { passages } = parseEnglishWork(spec!, ROOT);
      const body = passages.flatMap((p) => p.versions.schaff || []).join("\n");
      expect(body, id + " extra").not.toMatch(extra);
      expect(body, id + " keep").toMatch(keep);
    }
  }, 60_000);

  it("Word-Check: Didache is 16 chapters and does not swallow Constitutions", () => {
    const spec = discoverEnglishWorkSpecs(ROOT).find((s) => s.id === "didache");
    expect(spec).toBeTruthy();
    const { passages } = parseEnglishWork(spec!, ROOT);
    expect(passages).toHaveLength(16);
    const body = passages.flatMap((p) => p.versions.schaff || []).join("\n");
    expect(body).not.toMatch(/Concerning the Laity/i);
    expect(body).not.toMatch(/Constitutions of the Holy Apostles/i);
    expect(body).not.toMatch(/Philip Schaff/i);
    const last = (passages[15]!.versions.schaff || []).join(" ");
    expect(last).toMatch(/clouds of heaven/i);
    expect(last).toMatch(/Watch for your life/i);
  }, 60_000);

  it("Word-Check: Jerome Letter I opens on Innocent, not the editor's headnote", () => {
    const spec = discoverEnglishWorkSpecs(ROOT).find((s) => s.id === "jerome-letters");
    const { passages } = parseEnglishWork(spec!, ROOT);
    const letter1 = passages.find((p) => p.chapter === 1);
    expect(letter1).toBeTruthy();
    const opening = (letter1!.versions.schaff || []).join(" ");
    expect(opening).not.toMatch(/Not only the first of the letters/i);
    expect(opening).not.toMatch(/little band of enthusiasts/i);
    expect(opening).toMatch(/dearest Innocent/i);
  }, 60_000);

  it("Word-Check: Jerome Letter XXII opens on Jerome, not the editor's synopsis", () => {
    const spec = discoverEnglishWorkSpecs(ROOT).find((s) => s.id === "jerome-letters");
    const { passages } = parseEnglishWork(spec!, ROOT);
    const letter22 = passages.find((p) => /^Letter XXII\b/.test(p.heading));
    expect(letter22).toBeTruthy();
    const opening = (letter22!.versions.schaff || []).join(" ");
    expect(opening).not.toMatch(/Perhaps the most famous of all the letters/i);
    expect(opening).not.toMatch(/Written at Rome 384 a\.d/i);
    expect(opening).toMatch(/Hear, O daughter/i);
  }, 60_000);

  it("Word-Check: Jerome Letter II drops the date-line and keeps Jerome's words", () => {
    const spec = discoverEnglishWorkSpecs(ROOT).find((s) => s.id === "jerome-letters");
    const { passages } = parseEnglishWork(spec!, ROOT);
    const letter2 = passages.find((p) => /^Letter II\b/.test(p.heading));
    expect(letter2).toBeTruthy();
    const opening = (letter2!.versions.schaff || []).join(" ");
    expect(opening).not.toMatch(/Written from Antioch/i);
    expect(opening).toMatch(/How I long to be a member of your company/i);
  }, 60_000);

  it("Word-Check: Jerome's untranslated letters stay marked as summaries", () => {
    const spec = discoverEnglishWorkSpecs(ROOT).find((s) => s.id === "jerome-letters");
    const { passages } = parseEnglishWork(spec!, ROOT);
    const letter19 = passages.find((p) => /^Letter XIX\b/.test(p.heading));
    expect(letter19!.heading).toMatch(/summary only in this edition/);
    expect((letter19!.versions.schaff || []).join(" ")).toMatch(/Hosanna/i);
  }, 60_000);

  it("Word-Check: Jerome Letter XIV opens on Jerome, not Heliodorus's biography", () => {
    const spec = discoverEnglishWorkSpecs(ROOT).find((s) => s.id === "jerome-letters");
    const { passages } = parseEnglishWork(spec!, ROOT);
    const letter14 = passages.find((p) => /^Letter XIV\b/.test(p.heading));
    const opening = (letter14!.versions.schaff || []).join(" ");
    expect(opening).not.toMatch(/originally a soldier/i);
    expect(opening).toMatch(/^1\. So conscious are you/);
  }, 60_000);

  it("Word-Check: Jerome Letter IX drops the bantering-letter blurb", () => {
    const spec = discoverEnglishWorkSpecs(ROOT).find((s) => s.id === "jerome-letters");
    const { passages } = parseEnglishWork(spec!, ROOT);
    const letter9 = passages.find((p) => /^Letter IX\b/.test(p.heading));
    const opening = (letter9!.versions.schaff || []).join(" ");
    expect(opening).not.toMatch(/bantering letter/i);
    expect(opening).toMatch(/Heliodorus/);
  }, 60_000);

  it("Word-Check: numbered Jerome letters do not still open on Fremantle synopses", () => {
    const spec = discoverEnglishWorkSpecs(ROOT).find((s) => s.id === "jerome-letters");
    const { passages } = parseEnglishWork(spec!, ROOT);
    const leftovers: string[] = [];
    for (const p of passages) {
      const paras = p.versions.schaff || [];
      if (!paras.some((para) => /^\d+\.\s/.test(para))) continue;
      const first = paras[0] || "";
      if (/^\d+\.\s/.test(first) || isLetterSalutation(first)) continue;
      leftovers.push(p.heading + " :: " + first.slice(0, 100));
    }
    expect(leftovers).toEqual([]);
  }, 60_000);
});

describe("discoverEnglishWorkSpecs cache", () => {
  it("returns the same array instance for the same root", () => {
    const a = discoverEnglishWorkSpecs(ROOT);
    const b = discoverEnglishWorkSpecs(ROOT);
    expect(a).toBe(b);
    expect(a.length).toBeGreaterThan(0);
  }, 60_000);
});


describe("Nov 2026 library audit", () => {
  const parse = (id: string) => {
    const spec = discoverEnglishWorkSpecs(ROOT).find((s) => s.id === id);
    expect(spec, id).toBeTruthy();
    return parseEnglishWork(spec!, ROOT);
  };
  const text = (p: { versions: Record<string, string[]> }) => (Object.values(p.versions)[0] || []).join(" ");

  it("parses NPNF's double numbering 'Chapter 1 [I.]--' and keeps the opening chapters", () => {
    for (const id of ["on-grace-and-free-will", "on-rebuke-and-grace", "on-the-spirit-and-the-letter", "on-the-predestination-of-the-saints"]) {
      expect(parse(id).passages[0]!.heading, id).toMatch(/^Chapter 1 — /);
    }
  }, 60_000);

  it("shows each wrongly filled work's own text", () => {
    expect(text(parse("instructions-of-commodianus").passages[0]!)).toMatch(/My preface sets forth the way/);
    expect(parse("instructions-of-commodianus").passages.map(text).join(" ")).not.toMatch(/De Principiis|Origen/);
    const fuga = parse("de-fuga-in-persecutione");
    expect(fuga.work.title).toBe("On Flight in Persecution");
    expect(fuga.passages).toHaveLength(14);
    expect(text(fuga.passages[0]!)).toMatch(/^My brother Fabius/);
    const martyrs = parse("ad-martyras").passages;
    expect(martyrs).toHaveLength(6);
    expect(martyrs.map(text).join(" ")).not.toMatch(/Perpetua/);
    expect(parse("passion-of-the-holy-martyrs-perpetua-and-felicitas").passages.map(text).join(" ")).toMatch(/Vivia Perpetua/);
    expect(parse("commentary-on-john").passages.map((p) => p.heading)).not.toContain("Book XII");
    expect(parse("commentary-on-matthew").passages.map((p) => p.heading)).toContain("Book XII");
    const peter = parse("gospel-of-peter").passages;
    expect(peter).toHaveLength(14);
    expect(peter.map(text).join(" ")).not.toMatch(/Then answered all the people/);
    const inst = parse("divine-institutes").passages.map((p) => p.heading);
    for (const b of ["I", "II", "III", "IV", "V", "VI", "VII"]) expect(inst.some((h) => h.startsWith("Book " + b + " · ")), b).toBe(true);
    expect(parse("oration-of-eusebius").work.title).toBe("Oration in Praise of Constantine");
    expect(parse("life-of-constantine").passages).toHaveLength(4);
    expect(parse("extant-fragments-of-dionysius").passages.map(text).join(" ")).not.toMatch(/Manes|Manichæ/);
  }, 120_000);

  it("fixes units: Stromata I–VIII, Hilary's twelve books, the Great Catechism's forty chapters", () => {
    expect(parse("stromata").passages.map((p) => p.heading)).toEqual(["I", "II", "III", "IV", "V", "VI", "VII", "VIII"].map((n) => "Book " + n));
    expect(parse("on-the-trinity").passages).toHaveLength(12);
    const cat = parse("great-catechism").passages;
    expect(cat[0]!.heading).toBe("Prologue");
    expect(cat).toHaveLength(41);
  }, 60_000);

  it("keeps only the shorter Ignatian recension, chapter numbers unchanged", () => {
    const ign = parse("epistles-of-ignatius").passages;
    expect(ign).toHaveLength(92);
    expect(ign[0]!.heading).toBe("Ephesians · Chapter I — Praise of the Ephesians.");
    expect(ign[0]!.versions.schaff).toHaveLength(1);
    expect(text(ign[0]!)).toMatch(/your name, much-beloved in God/);
    expect(text(ign[0]!)).not.toMatch(/greatly-desired name/);
    expect(ign[20]!.heading).toMatch(/longer recension only/);
  }, 60_000);

  it("names the work in Chrysostom's multi-series volumes", () => {
    const h = parse("homilies-on-acts-and-romans").passages.map((p) => p.heading);
    expect(h[0]).toBe("Homilies on Acts · Homily I");
    expect(h[55]).toBe("Homilies on Romans · Homily I");
  }, 60_000);

  it("drops CCEL navigation and volume indexes", () => {
    for (const id of ["against-celsus", "homilies-on-matthew", "shows", "plea-for-the-christians"]) {
      const body = parse(id).passages.map(text).join(" ");
      expect(body, id).not.toMatch(/file:\/\/\/ccel|\/ccel\/schaff\//);
    }
  }, 60_000);

  it("takes the translator and edition from the source", () => {
    const w = parse("ad-martyras").work;
    expect(w.translator).toBe("S. Thelwall");
    expect(w.edition).toBe("Ante-Nicene Fathers, vol. III");
    expect(parse("on-lying").work.translator).toBe("H. Browne");
  }, 60_000);

  it("labels NPNF's one-line abridgements", () => {
    const basil = parse("basil-letters").passages;
    expect(basil.find((p) => p.heading.startsWith("Letter CCXCVII"))!.heading).toMatch(/summary only in this edition/);
    expect(basil[0]!.heading).toBe("Letter I");
  }, 60_000);
});

describe("Jerome Letters numbered sections (issue 320)", () => {
  it("does not display Letter I's Virgil line as its own paragraph", () => {
    const spec = discoverEnglishWorkSpecs(ROOT).find((s) => s.id === "jerome-letters");
    expect(spec).toBeTruthy();
    const letter = parseEnglishWork(spec!, ROOT).passages.find((p) => p.heading === "Letter I");
    expect(letter).toBeTruthy();
    const paras = letter!.versions.schaff;
    const staining = paras.filter((p) => /Staining his hoary hair with soiling dust/.test(p));
    expect(staining).toHaveLength(1);
    expect(staining[0]!.startsWith("10.")).toBe(true);
    expect(staining[0]!).toContain("exclaims:");
    expect(paras.some((p) => /^Such topics I must leave to other bards/.test(p))).toBe(false);
  }, 60_000);
});
