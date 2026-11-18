export function Navbar() {
  return (
    <>
      <header className="mx-5 flex flex-row justify-between border-b-2 border-gray-700 p-4 text-3xl font-bold">
        <div>
          <a href="/">tw</a>
        </div>

        <div>
          <a href="/about-me">about me</a>
        </div>

        <div>
          <a href="/projects">projects</a>
        </div>

        <div>
          <a href="/leetcode">leetcode</a>
        </div>

        <div>
          <a href="/blog">blog</a>
        </div>

        <div>
          <a href="/friends">friends</a>
        </div>
      </header>
    </>
  );
}
