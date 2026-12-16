import { itemName, listOptions, type ListItem, type SecondParent } from '@tangent/contracts';
import { Field, PhoneField, SelectField, t } from '@tangent/web-ui';

/** A form's other parent while it is being typed: shown only once asked for, so a family with one parent is asked once. */
export type SecondDraft = { name: string; phone: string; relation: string } | null;

/** What a form sends: the other parent if a name or phone was typed, else nothing. */
export const secondOf = (d: SecondDraft): SecondParent | undefined =>
  d && (d.name.trim() || d.phone.trim()) ? { name: d.name.trim(), phone: d.phone.trim(), ...(d.relation ? { relation: d.relation } : {}) } : undefined;

/**
 * The other parent at admission or in an application: their name, phone and (where the school's list is known) how they are
 * related. Errors come back from the server as `second.<field>`.
 */
export function SecondParentFields({ value, onChange, err, country, relations, label }: {
  value: SecondDraft; onChange: (v: SecondDraft) => void; err: Record<string, string>; country: string; relations?: ListItem[]; label: string;
}) {
  if (!value) return <button type="button" className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => onChange({ name: '', phone: '', relation: '' })}>{label}</button>;
  const put = (p: Partial<NonNullable<SecondDraft>>) => onChange({ ...value, ...p });
  const rels = relations ? listOptions(relations) : [];
  const name = <Field placeholder={t('admin.second_parent.name_example')} label={t('admin.second_parent.name')} value={value.name} onChange={(n) => put({ name: n })} error={err['second.name']} maxLength={80} />;
  return (
    <>
      {rels.length ? (
        <div className="two">
          {name}
          <SelectField label={t('admin.second_parent.relation')} value={value.relation} onChange={(relation) => put({ relation })} error={err['second.relation']}
            options={[{ value: '', label: t('admin.second_parent.not_said') }, ...rels.map((r) => ({ value: r.key, label: itemName(r) }))]} />
        </div>
      ) : name}
      <div className="fend">
        <div style={{ flex: 1, minWidth: 0 }}><PhoneField country={country} label={t('admin.second_parent.phone')} value={value.phone} onChange={(phone) => put({ phone })} error={err['second.phone']} /></div>
        <button type="button" className="btn sm" onClick={() => onChange(null)}>{t('admin.second_parent.remove')}</button>
      </div>
    </>
  );
}
