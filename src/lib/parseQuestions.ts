export type Difficulty = "Easy" | "Medium" | "Hard";

export type Question = {
  number: number;
  title: string;
  difficulty: Difficulty;
  url: string;
  solvedOn?: string;
  explanation: string;
};

export default function parseQuestions() {
  const files = import.meta.glob("../content/leetcode/*.md", {
    query: "?raw", // gives the file as a plain text string
    import: "default", // just the string itself, not a module object
    eager: true, // when the file is loaded: eager = now
  });

  const rawQuestionsArray = Object.values(files);

  const parsedQuestions: Question[] = [];

  // parses each question into a hashmap
  for (const item of rawQuestionsArray) {
    const sections = item.split("---").map((piece) => piece.trim());
    const details = sections[1].split("\n");
    const raw: Record<string, string> = {};

    // splits each detail of the question into key, value pairs
    for (const detail of details) {
      const colon = detail.indexOf(":");
      const key = detail.slice(0, colon).trim();
      const value = detail.slice(colon + 1).trim();
      raw[key] = value;
    }

    // builds the typed question from the raw text values
    const question: Question = {
      number: Number(raw["number"]),
      title: raw["title"],
      difficulty: raw["difficulty"] as Difficulty,
      url: raw["url"],
      solvedOn: raw["solvedOn"],
      explanation: sections[2], // the explanation of my solution
    };
    parsedQuestions.push(question);
  }

  return parsedQuestions;
}
