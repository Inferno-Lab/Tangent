import { useEffect, useState } from 'react';
import { Dialog } from './Dialog';
import { Presence } from './Presence';
import { t } from './i18n';

interface Ask {
  /** The question, naming the thing: "Remove the Science lab booking?" */
  title: string;
  /** What happens, and whether it can be undone. */
  body?: string;
  /** The button that does it, in the action's own words ("Remove it", "Cancel the leave"). */
  yes: string;
  /** A change that is not a loss (pausing, marking unpaid) asks with the plain button instead of the red one. */
  danger?: boolean;
  run: () => void;
}

let show: ((a: Ask) => void) | null = null;

/**
 * Asks before something that deletes, cancels or undoes, in the shell's one confirmation dialog: the question, what it
 * does, "Keep it" ("Not now" where nothing would be lost) and the action's own words. The action runs only on yes.
 */
export function confirmFirst(ask: Omit<Ask, 'run'>, run: () => void): void {
  // Every signed-in page sits in the shell, which mounts the dialog; without it nothing is done rather than done unasked.
  show?.({ ...ask, run });
}

/** The confirmation dialog, mounted once by the shell. */
export function ConfirmHost() {
  const [ask, setAsk] = useState<Ask | null>(null);
  useEffect(() => {
    show = setAsk;
    return () => { if (show === setAsk) show = null; };
  }, []);
  return (
    <Presence>
      {ask && (
        <Dialog title={ask.title} onClose={() => setAsk(null)} width={460}>
          {ask.body && <p style={{ marginTop: 0 }}>{ask.body}</p>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap', marginTop: ask.body ? 0 : 8 }}>
            <button type="button" className="btn" onClick={() => setAsk(null)}>{t(ask.danger === false ? 'ui.confirm.not_now' : 'ui.confirm.keep')}</button>
            <button type="button" className={`btn ${ask.danger === false ? 'pri' : 'dngf'}`} onClick={() => { setAsk(null); ask.run(); }}>{ask.yes}</button>
          </div>
        </Dialog>
      )}
    </Presence>
  );
}
