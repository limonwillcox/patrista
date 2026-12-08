import { useEffect } from "react";
import { useApp } from "../context/AppContext";

export function GivePage() {
  const { setActivePassage } = useApp();

  useEffect(() => {
    setActivePassage(null);
  }, [setActivePassage]);

  useEffect(() => {
    const previous = document.title;
    document.title = "Give — Patrista";
    return () => {
      document.title = previous;
    };
  }, []);

  return (
    <div className="give-page">
      <div className="give-body">
        <div className="give-ask">
          <p className="give-ask-text">Thank you for reading :)</p>
        </div>
      </div>
    </div>
  );
}
