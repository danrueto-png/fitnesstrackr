import { ExternalLink } from "lucide-react";
import { buildChatGptTdeePrompt } from "../lib/onboarding";
import { buildAiLaunchUrl } from "../lib/workout-export";

const defaultPrompt = buildChatGptTdeePrompt({ goal: "maintain" });

export function AskChatGptTdee({ prompt = defaultPrompt }: { prompt?: string }) {
  const launchUrl = buildAiLaunchUrl("chatgpt", prompt);
  return (
    <section aria-label="Estimate maintenance calories" style={{ display: "grid", gap: ".4rem" }}>
      <p className="metric-provenance">
        TDEE is the energy you burn in a day. Use the estimated maintenance calories as your starting point for Manual TDEE.
      </p>
      <div>
        <a href={launchUrl.includes("?q=") ? launchUrl : buildAiLaunchUrl("chatgpt", defaultPrompt)}
          target="_blank" rel="noreferrer" className="btn-teal download-link-btn">
          Ask ChatGPT for my TDEE <ExternalLink size={14} aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}
