/* eslint-disable */
// The phone home's markup: classes and structure are the design's. The mascot and pencil columns are replaced
// by an object illustration and filled bars. Values come from PhoneDashboard.
import { Fragment, type CSSProperties } from "react";
import { PageScope, ToastSlot, Icon } from "@tangent/web-ui";
import "./phone.css";
import { t } from '@tangent/web-ui';

export function PhoneView({ v }: { v: any }) {
  return (
    <PageScope page="phone" overlays={<ToastSlot toast={v.toast} />}>
      <div className="ph">
        <div className="top">
          <span className="lg" style={{ width: "44px", height: "44px", fontSize: "22px" } as CSSProperties}>
            {v.logo}
          </span>
          <div style={{ flex: "1", minWidth: "0" } as CSSProperties}>
            <small>{v.dayLine}</small>
            <h1>{v.greeting}</h1>
          </div>
          <button className="mini bell" aria-label={v.pending ? t('admin.phone.view.things_need_you', { pending: v.pending }) : t('admin.phone.view.notifications')} onClick={v.openApprovals}>
            <Icon name="notifications" />
            {v.pending > 0 && <i></i>}
          </button>
        </div>
        <div className="sc">
          <div className="two">
            {v.has.attendance && (
            <button type="button" className="bt a" aria-label={t('admin.phone.view.open_attendance')} onClick={() => v.goto("/attendance")} style={{ "--d": ".02s", border: "0", textAlign: 'start', font: "inherit", color: "inherit", cursor: "pointer", width: "100%" } as CSSProperties}>
              <small>{t('admin.phone.view.present_today')}</small>
              <div className="n num">
                {v.present}
                <span style={{ fontSize: "17px", opacity: ".6" } as CSSProperties}>/{v.total}</span>
              </div>
            </button>
            )}
            {v.has.fees && (
            <button type="button" className="bt v" aria-label={t('admin.phone.view.open_fees')} onClick={() => v.goto("/fees")} style={{ "--d": ".06s", border: "0", textAlign: 'start', font: "inherit", color: "inherit", cursor: "pointer", width: "100%" } as CSSProperties}>
              <small>{t('admin.today_view.fees_in_month', { month: v.feeMonth })}</small>
              <div className="n num">{v.fees}</div>
            </button>
            )}
          </div>
          <div className="bt w" style={{ "--d": ".1s", display: "flex", alignItems: "center", gap: "12px", padding: "16px 20px" } as CSSProperties}>
            <span className="itile"><Icon name="calendar" size={24} /></span>
            <div>
              <b className="fd" style={{ fontSize: "17px", letterSpacing: "-.02em" } as CSSProperties}>
                {v.headline}
              </b>
              <p style={{ margin: "4px 0 0", font: "400 13px/1.45 var(--fb)", color: "var(--ink2)" } as CSSProperties}>{v.subline}</p>
            </div>
          </div>
          <div className="bt w" style={{ "--d": ".14s" } as CSSProperties}>
            <div style={{ display: "flex", alignItems: "center", marginBottom: "4px" } as CSSProperties}>
              <b className="fd" style={{ fontSize: "17px", letterSpacing: "-.02em" } as CSSProperties}>
                {t('admin.phone.view.needs_you')}</b>
              <span className="chip a" style={{ marginInlineStart: "auto" } as CSSProperties}>
                {v.left} {t('admin.phone.view.left')}</span>
            </div>
            {v.items.map((it: any) => (
              <Fragment key={it.id}>
                <div className={`ap ${it.cls ?? ""}`}>
                  <span className="av" style={{ background: it.bg, color: it.fg } as CSSProperties}>
                    {it.i}
                  </span>
                  <div style={{ flex: "1", minWidth: "0" } as CSSProperties}>
                    <b>{it.t}</b>
                    <small>{it.s}</small>
                  </div>
                  <button className="btn" style={{ minHeight: "40px", padding: "0 16px" } as CSSProperties} disabled={it.still} onClick={it.go}>
                    {it.l}
                  </button>
                </div>
              </Fragment>
            ))}
            {v.clear && (
              <div style={{ textAlign: "center", padding: "8px 0" } as CSSProperties}>
                <div style={{ width: "120px", margin: "0 auto" } as CSSProperties}>
                  <span className="itile"><Icon name="checkCircle" size={24} /></span>
                </div>
                <b className="fd" style={{ fontSize: "17px" } as CSSProperties}>
                  {t('admin.phone.view.all_caught_up')}</b>
              </div>
            )}
          </div>
          {v.has.fees && (
          <button type="button" className="bt k" aria-label={t('admin.phone.view.open_fees')} onClick={() => v.goto("/fees")} style={{ "--d": ".18s", border: "0", textAlign: 'start', font: "inherit", color: "inherit", cursor: "pointer", width: "100%" } as CSSProperties}>
            <small>{v.barsTitle}</small>
            {v.barsEmpty ? (
              <p style={{ margin: "12px 0 0", font: "400 13px/1.45 var(--fb)", opacity: ".75" } as CSSProperties}>{t('admin.phone.view.payments_show_up_here_as')}</p>
            ) : (
              <div className="bars" role="img" aria-label={v.barsAlt}>
                {v.bars.map((h: any, $i: number) => (
                  <Fragment key={$i}>
                    <span>
                      <i style={{ height: `${h.h ?? ""}%`, background: h.c } as CSSProperties}></i>
                      <em>{h.n}</em>
                    </span>
                  </Fragment>
                ))}
              </div>
            )}
          </button>
          )}
        </div>
      </div>
    </PageScope>
  );
}
