/**
 * Where the receipt comes in: the file downloaded after contributing, or its text pasted (a phone
 * may not reach its downloads). The file picker is the page's own button over a hidden input, so
 * its words are the page's, not the browser's language. Choosing a file checks it at once; pasted
 * text is checked on "Verify".
 */
import { useRef, useState } from "react";
import { Button } from "../../ui";

export function ReceiptInput(props: { busy: boolean; onCheck: (text: string) => void }) {
  const [text, setText] = useState("");
  const [file, setFile] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  return (
    <section className="glass-card space-y-4 p-4 sm:p-6">
      <div className="space-y-2">
        <p className="text-[10px] font-medium uppercase tracking-widest text-muted">Receipt file</p>
        <input
          ref={picker}
          type="file"
          accept="application/json,.json"
          aria-label="Receipt file"
          className="hidden"
          onChange={(e) => {
            const chosen = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (!chosen) return;
            setFile(chosen.name);
            void chosen.text().then(props.onCheck);
          }}
        />
        <div className="flex min-w-0 items-center gap-3">
          <Button
            variant="secondary"
            size="compact"
            disabled={props.busy}
            onClick={() => picker.current?.click()}
          >
            Choose a file
          </Button>
          <span className="truncate text-xs text-muted">{file ?? "No file chosen"}</span>
        </div>
      </div>
      <label className="block space-y-2">
        <span className="text-[10px] font-medium uppercase tracking-widest text-muted">
          Or paste its text
        </span>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          placeholder='{"ceremony_id": "…", "anchor": …, "seq": …, "records": […]}'
          className="h-32 w-full border border-border bg-surface p-2 text-base break-all text-text sm:text-xs"
        />
      </label>
      <Button disabled={props.busy || text.trim() === ""} onClick={() => props.onCheck(text)}>
        {props.busy ? "Verifying…" : "Verify"}
      </Button>
    </section>
  );
}
