/**
 * What a log line says beside who did it: the server writes it as `key: value · key: value`; each pair reads as its own small
 * chip (the key quiet, the value in ink) instead of a run of code. A part that is not a pair stays as it was written.
 */
export function AuditDetail({ actor, detail }: { actor: string; detail?: string | null }) {
  const parts = (detail ?? '').split(' · ').map((p) => p.trim()).filter(Boolean);
  return (
    <small>
      {actor}
      {parts.map((p, i) => {
        const m = /^([A-Za-z][A-Za-z _-]{0,23}):\s*(.+)$/.exec(p);
        return m
          ? <span key={i} className="adc"><i>{m[1]!.replace(/[_-]/g, ' ')}</i> {m[2]}</span>
          : <span key={i} className="adc">{p}</span>;
      })}
    </small>
  );
}
