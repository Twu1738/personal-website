import parseQuestions from "../lib/parseQuestions";

export default function LeetCode() {
  const onClick = () => {
    parseQuestions();
  };
  return (
    <div>
      <p>Leetcode Page</p>
      <button onClick={onClick}>click me</button>
    </div>
  );
}
