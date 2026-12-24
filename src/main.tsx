import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import "./index.css";
import RootLayout from "./layouts/RootLayout";
import Intro from "./pages/Intro";
import Home from "./pages/Home";
import AboutMe from "./pages/AboutMe";
import Projects from "./pages/Projects";
import LeetCode from "./pages/LeetCode";
import Blog from "./pages/Blog";
import Friends from "./pages/Friends";

const router = createBrowserRouter([
  // the intro is full-screen, without the navbar and footer
  { path: "/", element: <Intro /> },
  {
    element: <RootLayout />,
    children: [
      { path: "home", element: <Home /> },
      { path: "about-me", element: <AboutMe /> },
      { path: "projects", element: <Projects /> },
      { path: "leetcode", element: <LeetCode /> },
      { path: "blog", element: <Blog /> },
      { path: "friends", element: <Friends /> },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
