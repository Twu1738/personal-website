import { Link } from "react-router";
import Hero from "../components/Hero";

const pages = [
  { to: "/home", label: "home" },
  { to: "/about-me", label: "about me" },
  { to: "/projects", label: "projects" },
  { to: "/leetcode", label: "leetcode" },
  { to: "/blog", label: "blog" },
  { to: "/friends", label: "friends" },
];

export default function Intro() {
  return (
    <div className="relative h-dvh min-h-130 w-full overflow-hidden">
      <Hero className="h-full" />
      <div className="absolute inset-y-0 left-0 flex flex-col justify-center px-16 sm:px-48">
        <p className="mb-6 text-sm text-gray-400">Note: the website is a work in progress</p>
        <nav aria-label="Pages">
          <ul className="flex flex-col gap-4 text-3xl">
            {pages.map((page) => (
              <li key={page.to}>
                <Link
                  to={page.to}
                  className="text-gray-300 transition-colors hover:text-pink-200 focus-visible:text-pink-200"
                >
                  {page.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </div>
  );
}
