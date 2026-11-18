export default function parseQuestions() {
  const files = import.meta.glob("../content/leetcode/*.md", {
    query: "?raw", // gives the file as a plain text string
    import: "default", // just the string itself, not a module object
    eager: true, // when the file is loaded: eager = now
  });

  const questions = Object.values(files);
  console.log(questions);
}
