import { useEffect } from "react";
import { PatientChat } from "./pages/PatientChat.tsx";
import { useStrings, useUiStore } from "./store/ui-store.ts";

// One page for now; the staff dashboard (/staff) arrives in Phase 4. The Worker serves index.html
// for every path (SPA mode in wrangler.jsonc), so a small path switch will be enough, no router.
export default function App() {
  const language = useUiStore((state) => state.language);
  const t = useStrings();

  // Setting dir on <html> flips the whole layout (Tailwind's start/end utilities follow it).
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
    document.title = t.pageTitle;
  }, [language, t.pageTitle]);

  return <PatientChat />;
}
