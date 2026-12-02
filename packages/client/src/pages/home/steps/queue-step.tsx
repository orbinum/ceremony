/**
 * The line's step: join it, wait for the turn (which starts on its own unless that is unticked
 * here), or leave. `siteKey` is the deployment's Turnstile
 * site key (`null`: no check, a local run; `undefined`: not known yet). Joining waits for a solve;
 * each attempt spends its token and gets a fresh widget. When the line let go of this account
 * while the page was away (`dropped`), it says why above the way back in; joining or leaving on
 * purpose clears that (`onForget`).
 */
import { QUEUE_RULES } from "@orbinum-ceremony/core";
import { useCallback, useState } from "react";
import { joinQueue, leaveQueue, type Slot } from "../../../api";
import { Button, Notice, NotifyToggle, SoundToggle, Turnstile } from "../../../ui";
import { errorText } from "../text";
import type { Dropped } from "./types";

const CLAIM_S = QUEUE_RULES.claimWindowMs / 1000;

const DROPPED: Record<Dropped, string> = {
  absent:
    "You are no longer in line: this page stopped checking in for over a minute (a closed or sleeping tab, a locked phone), so the line moved on without you. Join again when you can keep this page open.",
  missed: `Your turn passed: it was not started within ${CLAIM_S} seconds. Join again; with "Start my turn automatically" ticked, it starts on its own.`,
};

export function QueueStep(props: {
  slot: Slot | undefined;
  error: unknown;
  reload: () => void;
  siteKey: string | null | undefined;
  autoStart: boolean;
  onAutoStart: (on: boolean) => void;
  dropped: Dropped | null;
  onForget: () => void;
}) {
  const { slot, siteKey } = props;
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>();
  const [token, setToken] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const onToken = useCallback((t: string | null) => setToken(t), []);

  const act = async (step: () => Promise<unknown>) => {
    setBusy(true);
    setActionError(undefined);
    try {
      await step();
      props.reload();
    } catch (e) {
      setActionError(e);
    } finally {
      setBusy(false);
    }
  };

  const join = async () => {
    props.onForget();
    try {
      await joinQueue(token ?? undefined);
    } finally {
      setToken(null);
      setRound((r) => r + 1);
    }
  };

  const errors = (
    <>
      {props.error !== undefined && <Notice tone="error">{errorText(props.error)}</Notice>}
      {actionError !== undefined && <Notice tone="error">{errorText(actionError)}</Notice>}
    </>
  );

  if (slot?.position != null) {
    return (
      <>
        <div className="border border-border bg-surface">
          <div className="flex items-center gap-4 p-4">
            <span className="font-sans text-3xl font-black text-accent">#{slot.position}</span>
            <div className="min-w-0 text-xs">
              <p className="font-medium text-text">
                {slot.position === 1 ? "You are next." : "Your place in line."}
              </p>
              <p className="mt-0.5 text-muted">
                <span className="hidden sm:inline">
                  Keep this page open (other tabs are fine): a chime, and a notification if you
                  allow it, tells you at 3 turns left and when your turn comes.
                </span>
                <span className="sm:hidden">
                  Keep this page in front with the screen on: a chime tells you at 3 turns left and
                  when your turn comes.
                </span>{" "}
                {props.autoStart
                  ? "Your turn then starts on its own."
                  : `Then you have ${CLAIM_S} seconds to start.`}
              </p>
              <label className="mt-2 flex cursor-pointer items-center gap-2 text-text">
                <input
                  type="checkbox"
                  checked={props.autoStart}
                  onChange={(e) => props.onAutoStart(e.target.checked)}
                  className="h-4 w-4 accent-current"
                />
                Start my turn automatically
              </label>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2">
            <div className="flex min-w-0 items-center gap-4">
              <SoundToggle />
              <NotifyToggle />
            </div>
            <Button
              variant="secondary"
              size="compact"
              disabled={busy}
              onClick={() => {
                props.onForget();
                void act(leaveQueue);
              }}
            >
              Leave the line
            </Button>
          </div>
        </div>
        {errors}
      </>
    );
  }

  if (slot && slot.phase !== "OPEN") {
    return (
      <>
        <Notice tone="info">
          {slot.phase === "SCHEDULED"
            ? "The line opens when the ceremony opens. Come back then."
            : slot.phase === "PAUSED"
              ? "The ceremony is paused. The line reopens shortly."
              : "The ceremony is no longer taking contributions."}
        </Notice>
        {errors}
      </>
    );
  }

  const checked = siteKey === null || (siteKey !== undefined && token !== null);
  return (
    <>
      {props.dropped && <Notice tone="info">{DROPPED[props.dropped]}</Notice>}
      <p>
        Contributions run one at a time. Join the line and keep this page open: when your turn comes
        you have {CLAIM_S} seconds to start it.
      </p>
      {siteKey && <Turnstile key={round} siteKey={siteKey} action="join" onToken={onToken} />}
      <Button wide disabled={busy || !slot || !checked} onClick={() => void act(join)}>
        Join the line
      </Button>
      {errors}
    </>
  );
}
