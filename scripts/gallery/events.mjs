/**
 * Biblical events with Commons categories and Wikidata ids used only as
 * search keys. A file is tagged with an event when it comes from that
 * category or depicts that Q-id — not from the filename alone.
 */
export const BIBLICAL_EVENTS = [
  {
    id: "annunciation",
    label: "The Annunciation",
    qid: "Q154045",
    categories: ["Annunciation", "Paintings of the Annunciation"]
  },
  {
    id: "nativity",
    label: "The Nativity",
    qid: "Q51635",
    categories: ["Nativity of Jesus Christ", "Paintings of the nativity of Jesus Christ"]
  },
  {
    id: "adoration-magi",
    label: "Adoration of the Magi",
    qid: "Q39387",
    categories: ["Adoration of the Magi"]
  },
  {
    id: "flight-egypt",
    label: "The Flight into Egypt",
    qid: "Q51634",
    categories: ["Flight into Egypt"]
  },
  {
    id: "baptism",
    label: "The Baptism of Christ",
    qid: "Q187029",
    categories: ["Baptism of Jesus Christ"]
  },
  {
    id: "transfiguration",
    label: "The Transfiguration",
    qid: "Q201262",
    categories: ["Transfiguration of Jesus Christ"]
  },
  {
    id: "raising-lazarus",
    label: "The Raising of Lazarus",
    qid: null,
    categories: ["Resurrection of Lazarus"]
  },
  {
    id: "entry-jerusalem",
    label: "Entry into Jerusalem",
    qid: null,
    categories: ["Triumphal entry into Jerusalem"]
  },
  {
    id: "last-supper",
    label: "The Last Supper",
    qid: "Q51636",
    categories: ["Last Supper"]
  },
  {
    id: "crucifixion",
    label: "The Crucifixion",
    qid: "Q51600",
    categories: ["Crucifixion of Christ", "Paintings of the crucifixion of Christ"]
  },
  {
    id: "deposition",
    label: "The Deposition",
    qid: "Q133659",
    categories: ["Descent from the Cross"]
  },
  {
    id: "resurrection",
    label: "The Resurrection",
    qid: "Q51638",
    categories: ["Resurrection of Christ"]
  },
  {
    id: "ascension",
    label: "The Ascension",
    qid: "Q56805",
    categories: ["Ascension of Christ"]
  },
  {
    id: "pentecost",
    label: "Pentecost",
    qid: "Q39864",
    categories: ["Pentecost"]
  },
  {
    id: "good-samaritan",
    label: "The Good Samaritan",
    qid: null,
    categories: ["Parable of the Good Samaritan"]
  },
  {
    id: "prodigal-son",
    label: "The Prodigal Son",
    qid: null,
    categories: ["The Return of the Prodigal Son", "Parable of the Prodigal Son"]
  },
  {
    id: "binding-isaac",
    label: "The Binding of Isaac",
    qid: "Q219831",
    categories: ["Binding of Isaac"]
  },
  {
    id: "noah",
    label: "Noah's Ark",
    qid: null,
    categories: ["Noah's Ark"]
  },
  {
    id: "moses-sinai",
    label: "Moses on Sinai",
    qid: null,
    categories: ["Moses on Mount Sinai"]
  },
  {
    id: "david-goliath",
    label: "David and Goliath",
    qid: null,
    categories: ["David and Goliath"]
  },
  {
    id: "daniel-lions",
    label: "Daniel in the lions' den",
    qid: null,
    categories: ["Daniel in the lions' den"]
  },
  {
    id: "jonah",
    label: "Jonah",
    qid: null,
    categories: ["Jonah and the whale"]
  },
  {
    id: "creation-adam",
    label: "The Creation of Adam",
    qid: null,
    categories: ["Sistine Chapel ceiling - Creation of Adam"]
  },
  {
    id: "eden",
    label: "The Garden of Eden",
    qid: "Q19014",
    categories: ["Garden of Eden"]
  },
  {
    id: "last-judgment",
    label: "The Last Judgment",
    qid: "Q331761",
    categories: ["Last Judgment"]
  }
];

/** Catalog ids that are collections or documents, not a person to search for in art. */
export const SKIP_AUTHOR_IDS = new Set([
  "councils",
  "apostolic",
  "unknown",
  "didache",
  "barnabas",
  "mathetes"
]);
