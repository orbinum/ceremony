/**
 * The contributor's page: what the ceremony is and where it stands, then how to contribute as
 * guided steps, beside how it works. Whether there is a ceremony at all is unknown until the
 * status answers; before the announcement the sign-in step already says why nobody can sign in,
 * so no sign-in notice is shown. While the session loads the steps show placeholders; a failed
 * load shows only its notice. Once the ceremony is finalized, its transcript hash takes the steps' place.
 */
import { ApiError, getConfig, getMe, getStatus, signOut } from "../../api";
import { usePoll } from "../../hooks";
import { Notice } from "../../ui";
import { SiteHeader } from "../layout";
import { About } from "./about";
import { CeremonyStatus, FinalizedRecord } from "./status";
import { Journey } from "./journey";
import { errorText } from "./text";
import { useSignInOutcome } from "./sign-in";

export function Home() {
  const outcome = useSignInOutcome();
  const { data: me, error, reload } = usePoll(getMe, 60_000);
  const { data: config } = usePoll(getConfig, 3_600_000);
  const { data: status, error: statusError } = usePoll(getStatus, 15_000);
  const announced =
    status !== undefined
      ? true
      : statusError === undefined
        ? undefined
        : !(statusError instanceof ApiError && statusError.code === "not-configured");

  return (
    <>
      <SiteHeader
        network={config?.network}
        account={me && { login: me.login, signOut: () => void signOut().then(reload) }}
      />

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:space-y-8 sm:py-12">
        <section className="max-w-3xl space-y-3">
          <p className="text-[10px] font-medium uppercase tracking-widest text-muted">
            Groth16 phase-2 · Orbinum circuits
          </p>
          <h1 className="wordmark text-3xl leading-tight sm:text-5xl">Trusted Setup Ceremony</h1>
          <p className="text-sm leading-relaxed text-muted">
            Orbinum's private transactions are proven with keys that need secret randomness to be
            made. Add yours: as long as one contributor keeps their secret out of anyone's hands,
            the keys are safe. It takes a few minutes in your browser.
          </p>
        </section>

        <CeremonyStatus status={status} announced={announced !== false} />

        {outcome && announced && <Notice tone="error">{outcome}</Notice>}
        {error !== undefined && <Notice tone="error">{errorText(error)}</Notice>}

        <div className="grid gap-6 sm:gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
          {status?.phase === "FINALIZED" ? (
            <FinalizedRecord />
          ) : (
            <section className="glass-card min-w-0 p-4 sm:p-8">
              <h2 className="mb-6 text-[10px] font-medium uppercase tracking-widest text-muted">
                How to contribute
              </h2>
              {(me !== undefined || error === undefined) && (
                <Journey me={me} config={config} announced={announced} reloadMe={reload} />
              )}
            </section>
          )}
          <About />
        </div>
      </main>
    </>
  );
}
