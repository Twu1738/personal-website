export default function parseQuestions() {
  const files = import.meta.glob("../content/leetcode/*.md", {
    query: "?raw", // gives the file as a plain text string
    import: "default", // just the string itself, not a module object
    eager: true, // when the file is loaded: eager = now
  });

  const questionsArray = Object.values(files);

  const questions = [];

  // parses each question into a hashmap
  for (const item of questionsArray) {
    const temp = item.split("---").map((piece) => piece.trim());
    const details = temp[1].split("\n");
    const question: Record<string, string> = {};

    // splits each detail of the question into key, value pairs
    for (const detail of details) {
      const colon = detail.indexOf(":");
      const key = detail.slice(0, colon).trim();
      const value = detail.slice(colon + 1).trim();
      question[key] = value;
    }

    // adds the explanation of my solution to the question
    question["explanation"] = temp[2];

    questions.push(question);
  }

  console.log(questions);
}
