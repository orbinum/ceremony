/**
 * Copies a value to the clipboard and says so for a moment. Where the clipboard is refused (an
 * insecure origin, a denied permission) it says that instead; the value stays selectable beside it.
 */
import { useState } from "react";

export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = () =>
    void navigator.clipboard.writeText(value).then(
      () => setState("copied"),
      () => setState("failed"),
    );
  return (
    <button
      type="button"
      onClick={copy}
      onBlur={() => setState("idle")}
      onMouseLeave={() => setState("idle")}
      className="btn-ghost shrink-0 px-2 py-1 text-[10px] font-medium uppercase tracking-widest"
    >
      {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : label}
    </button>
  );
}
