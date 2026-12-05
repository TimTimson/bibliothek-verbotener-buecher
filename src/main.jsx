import { StrictMode, Suspense, lazy, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./shelf.css";
import Story from "./Story.jsx";
// Eine Seite (Scrollytelling + Erkundung). #zuordnen = Arbeitsansicht für die händische Themen-Zuordnung –
// nur im Dev-Server (speichert über /api/themen); im öffentlichen Build ist sie nicht enthalten.
const Zuordnen = import.meta.env.DEV
  ? lazy(() => import("./Zuordnen.jsx"))
  : null;
const current = () =>
  Zuordnen && location.hash.slice(1) === "zuordnen" ? "zuordnen" : "story";

function Root() {
  const [view, setView] = useState(current);
  useEffect(() => {
    const on = () => {
      setView(current());
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  if (view === "zuordnen") {
    return (
      <>
        <nav className="topnav">
          <a href="#">← Verbannte Bücher</a>
          <span className="brand">Themen zuordnen</span>
        </nav>
        <Suspense fallback={null}>
          <Zuordnen />
        </Suspense>
      </>
    );
  }
  return <Story />;
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
