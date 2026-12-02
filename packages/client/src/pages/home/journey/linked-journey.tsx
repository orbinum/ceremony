/**
 * The five steps for a signed-in account with a linked wallet: each is done, current or upcoming
 * from what the coordinator (the account's slot) and the turn say, and only the current one asks
 * for anything. The turn's state belongs here, shared by the contribute and sign steps; when a turn
 * ends, the slot and the account are read again. A session that ended unsigned (the CLI ends its
 * sessions without signing) reopens the sign step until it is signed or can no longer be. A chime
 * plays when three turns or fewer are left and when the turn comes. While a turn computes or signs,
 * a newer build waits to reload, and from joining the line to the end of the turn the screen is
 * kept on where the browser allows it. Whoever is next polls the line faster, and the turn starts
 * on its own unless that is turned off. After a reload, a recorded contribution's receipt can be
 * downloaded again. If the line let go of this account while the page was away (it stopped checking
 * in, or the turn passed unstarted), the line's step says so.
 */
import { CEREMONY_LAYOUT } from "@orbinum-ceremony/core";
import { useEffect, useState } from "react";
import { type Config, getSlot, leaveQueue, type Me } from "../../../api";
import { usePoll, useTurn } from "../../../hooks";
import { Step, type StepState, useHoldReload } from "../../../ui";
import {
  CliOption,
  ContributeStep,
  QueueStep,
  ReceiptDownload,
  SignStep,
  WalletStep,
} from "../steps";
import { accountLine, STEP_ABOUT, STEP_TITLES } from "../text";
import { LINE_POLL_MS, NEXT_POLL_MS } from "./constants";
import { useAutoStart } from "./use-auto-start";
import { useDroppedFromLine } from "./use-dropped-from-line";
import { useQueueChimes } from "./use-queue-chimes";
import { useTurnTitle } from "./use-turn-title";
import { useWakeLock } from "./use-wake-lock";

export function LinkedJourney(props: { me: Me; config: Config | undefined; reloadMe: () => void }) {
  const { me, reloadMe } = props;
  const [nextUp, setNextUp] = useState(false);
  const slotPoll = usePoll(getSlot, nextUp ? NEXT_POLL_MS : LINE_POLL_MS);
  const slot = slotPoll.data;
  if ((slot?.position === 1) !== nextUp) setNextUp(slot?.position === 1);
  const turn = useTurn(me, () => {
    slotPoll.reload();
    reloadMe();
  });
  const kind = turn.state.kind;
  const session = slot?.slot ?? null;
  const contributed = me.linked?.changeRefusal === "already-linked";
  const unsigned = me.linked?.unsignedSeq ?? null;
  const resuming = unsigned !== null && session === null && kind === "idle";
  const turning = kind === "running" || kind === "failed" || (session !== null && kind === "idle");
  const signing = kind === "signing" || kind === "done" || resuming;
  const finished =
    kind === "done" || (contributed && session === null && kind === "idle" && unsigned === null);
  const { resume } = turn;
  useEffect(() => {
    if (resuming && unsigned !== null) void resume(unsigned);
  }, [resuming, unsigned, resume]);
  const turnWaiting = session !== null && !session.claimed && kind === "idle";
  const [autoStart, setAutoStart] = useAutoStart(
    turnWaiting && session ? session.seq : null,
    turn.start,
  );
  const [dropped, forgetDropped] = useDroppedFromLine(me.ceremonyId, slot);
  useTurnTitle(turnWaiting);
  useQueueChimes(slot?.position ?? null, turnWaiting);
  const working = kind === "running" || (turn.state.kind === "signing" && !turn.state.resumed);
  useHoldReload(working);
  useWakeLock(slot?.position != null || session !== null || working);

  const states: StepState[] = [
    "done",
    "done",
    finished || turning || signing ? "done" : "current",
    finished || signing ? "done" : turning ? "current" : "upcoming",
    finished ? "done" : kind === "signing" || resuming ? "current" : "upcoming",
  ];
  const linked = me.linked;
  return (
    <ol>
      <Step n={1} title={STEP_TITLES[0]} state="done" summary={`Signed in as @${me.login}`} />
      <Step
        n={2}
        title={STEP_TITLES[1]}
        state="done"
        summary={linked && accountLine(linked.scheme, linked.account)}
      >
        <WalletStep me={me} onLinked={reloadMe} />
      </Step>
      <Step
        n={3}
        title={STEP_TITLES[2]}
        state={states[2] as StepState}
        summary={states[2] === "done" ? "Your turn came." : STEP_ABOUT[2]}
      >
        {states[2] === "current" && slot && (
          <>
            <QueueStep
              slot={slot}
              error={slotPoll.error}
              reload={slotPoll.reload}
              siteKey={props.config?.turnstileSiteKey}
              autoStart={autoStart}
              onAutoStart={setAutoStart}
              dropped={dropped}
              onForget={forgetDropped}
            />
            {slot.phase === "OPEN" && <CliOption />}
          </>
        )}
      </Step>
      <Step
        n={4}
        title={STEP_TITLES[3]}
        state={states[3] as StepState}
        summary={states[3] === "done" ? "Your contribution was verified." : STEP_ABOUT[3]}
      >
        {states[3] === "current" && slot && (
          <ContributeStep
            turn={turn}
            slot={slot}
            autoStart={autoStart}
            onSkip={async () => {
              forgetDropped();
              await leaveQueue();
              slotPoll.reload();
            }}
          />
        )}
      </Step>
      <Step
        n={5}
        title={STEP_TITLES[4]}
        state={states[4] as StepState}
        summary={
          finished && kind !== "done" ? (
            <>
              Your contribution is recorded in the{" "}
              <a
                className="underline hover:text-accent"
                href={`/artifacts/${CEREMONY_LAYOUT.transcript}`}
              >
                transcript
              </a>
              . Thank you.
            </>
          ) : (
            STEP_ABOUT[4]
          )
        }
        last
      >
        {signing && <SignStep turn={turn} me={me} />}
        {finished && kind !== "done" && <ReceiptDownload />}
      </Step>
    </ol>
  );
}
