/**
 * The "Verify a Receipt" page: a contributor's receipt (the file, or its text) checked in this
 * browser against the transcript this site publishes, each check with its outcome, and what the
 * receipt says. The checks prove the receipt is part of this site's record; that the record is the
 * ceremony Orbinum announced is what the full verification establishes, from the announcement's
 * hash published on Orbinum's own channels, so the page points there.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { getConfig, getMe, signOut } from "../../api";
import { usePoll } from "../../hooks";
import { Notice } from "../../ui";
import { SiteHeader } from "../layout";
import { CheckList } from "./check-list";
import { ReceiptInput } from "./receipt-input";
import { ReceiptSummary } from "./receipt-summary";
import { type CheckedReceipt, runReceiptCheck } from "./run-receipt-check";

type State =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "done"; result: CheckedReceipt }
  | { kind: "failed"; message: string };

export function VerifyReceipt() {
  const { data: config } = usePoll(getConfig, 3_600_000);
  const { data: me, reload } = usePoll(getMe, 60_000);
  const [state, setState] = useState<State>({ kind: "idle" });

  useEffect(() => {
    const previous = document.title;
    document.title = "Verify a Receipt · Orbinum Trusted Setup Ceremony";
    return () => {
      document.title = previous;
    };
  }, []);

  const check = (text: string) => {
    setState({ kind: "checking" });
    runReceiptCheck(text).then(
      (result) => setState({ kind: "done", result }),
      (error: unknown) =>
        setState({
          kind: "failed",
          message: error instanceof Error ? error.message : "The receipt could not be checked.",
        }),
    );
  };

  const passed =
    state.kind === "done" && state.result.checks.every((c) => c.ok !== false)
      ? state.result.checks.find((c) => c.id === "attestation")?.ok === null
        ? "This receipt is recorded in the transcript. Its session was not signed by the wallet."
        : "This receipt is recorded in the transcript, signed by its wallet."
      : null;

  return (
    <>
      <SiteHeader
        network={config?.network}
        account={me && { login: me.login, signOut: () => void signOut().then(reload) }}
      />
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:space-y-8 sm:py-12">
        <section className="max-w-3xl space-y-3">
          <p className="text-[10px] font-medium uppercase tracking-widest text-muted">
            Public record
          </p>
          <h1 className="wordmark text-3xl leading-tight sm:text-5xl">Verify a Receipt</h1>
          <p className="text-sm leading-relaxed text-muted">
            Check that a contribution receipt is part of the ceremony's public transcript: its
            records unchanged and in the transcript, the whole session, and the wallet's signatures.
            Everything is checked in this browser; the receipt is not sent anywhere.
          </p>
        </section>

        <div className="space-y-6">
          <ReceiptInput busy={state.kind === "checking"} onCheck={check} />

          {state.kind === "failed" && <Notice tone="error">{state.message}</Notice>}

          {state.kind === "done" && (
            <section className="glass-card space-y-5 p-4 sm:p-6">
              {passed ? (
                <p className="font-sans text-base font-bold text-success">{passed}</p>
              ) : (
                <p className="font-sans text-base font-bold text-error">
                  This receipt does not match the transcript.
                </p>
              )}
              <ReceiptSummary receipt={state.result.receipt} />
              <CheckList checks={state.result.checks} />
            </section>
          )}

          <p className="text-xs leading-relaxed text-muted">
            These checks use the transcript this site serves. To verify the whole ceremony
            independently, from the announcement hash Orbinum published on its own channels, use{" "}
            <Link to="/archive" className="underline hover:text-accent">
              Verify it yourself
            </Link>{" "}
            in the archive.
          </p>
        </div>
      </main>
    </>
  );
}
