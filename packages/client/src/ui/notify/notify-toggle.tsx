/**
 * Asks for system notifications about one's turn, so the tab can stay in the background: a click
 * here is the gesture the browser wants before it asks. Once granted or blocked it only says so;
 * changing that is the browser's setting. Not shown on phones, whose browsers notify only from a
 * service worker, nor where there are no notifications.
 */
import { useState } from "react";

export function NotifyToggle() {
  const [permission, setPermission] = useState(() =>
    typeof Notification === "undefined" ? null : Notification.permission,
  );
  if (permission === null) return null;
  const ask = () => void Notification.requestPermission().then(setPermission);
  const label =
    permission === "granted"
      ? "Notifications on"
      : permission === "denied"
        ? "Notifications blocked"
        : "Notify me";
  return (
    <button
      type="button"
      onClick={ask}
      disabled={permission !== "default"}
      className="hidden min-w-0 items-center gap-2 text-left text-xs text-muted hover:text-text disabled:hover:text-muted sm:inline-flex"
    >
      <svg
        viewBox="0 0 24 24"
        className={`h-4 w-4 shrink-0 ${permission === "granted" ? "text-accent" : ""}`}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        {permission === "denied" && <path d="m3 3 18 18" />}
      </svg>
      <span className="font-medium text-text">{label}</span>
    </button>
  );
}
