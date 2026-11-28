/* eslint-disable */
// One school's markup: classes and structure are the design's. Values come from SchoolPage.
import { Fragment, type CSSProperties } from "react";
import { DEFAULT_BRAND, hueOf, hueTokens } from '@tangent/contracts';
import { LogoImage, MenuButton, PageScope, Presence, Select, ToastSlot, Segmented, Icon } from "@tangent/web-ui";
import "./school.css";
import { t as tr, EmptyNote } from '@tangent/web-ui';

// The school's own deep colour, worked out from its brand colour, so its page header looks like its admin (the School board).
const schoolColours = (colour: string) => {
  const t = hueTokens(hueOf(/^#[0-9a-fA-F]{6}$/.test(colour ?? '') ? colour : DEFAULT_BRAND), 'light');
  return Object.fromEntries(['hero', 'on-deep', 'on-deep2', 'bright', 'on-bright', 'deep2', 'deep3'].map((k) => [`--${k}`, t[k]]));
};

export function SchoolView({ v }: { v: any }) {
  return (
    <PageScope
      page="school"
      className={`${v.shk ?? ""}`}
      overlays={
        <>
          
          {v.sup && (
            <>
              <div className="glow" aria-hidden="true"></div>
              <div className="sbar" role="status">
                <Icon name="shield" size={16} />
                {tr('console.school.view.inside')}{' '}{v.shortName} {tr('console.school.view.read_only')}<span className="c num">{v.clock} {tr('console.school.view.left')}</span>
                <button onClick={v.endSup}>{tr('console.school.view.end_session')}</button>
              </div>
            </>
          )}
          <Presence>{v.dialog}</Presence>
          <ToastSlot toast={v.toast} />
        </>
      }
    >
      <main className="mn">
        <div className="crumb rise">
          <a href={v.fleetHref} onClick={v.toFleet}>
            {tr('console.school.view.fleet')}</a>
          <Icon name="caretRight" size={14} />
          <b style={{ color: "var(--ink)" } as CSSProperties}>{v.name}</b>
        </div>
        <header className="hd sdeep rise" style={{ "--d": ".05s", gap: "16px", flexWrap: "wrap", ...schoolColours(v.color) } as CSSProperties}>
          <span className="slogo">
            <LogoImage className="slogoi" src={v.logoUrl} fallback={v.logoText} />
          </span>
          <div className="ht" style={{ flexBasis: "280px" } as CSSProperties}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" } as CSSProperties}>
              <h1>{v.name}</h1>
              <span className={`chip ${v.stChip ?? ""}`} style={{ height: "30px" } as CSSProperties}>
                {v.stText}
              </span>
            </div>
            <p>{v.subtitle}</p>
          </div>
          <div className="ha">
          {v.canSupport && (
            <button className="btn" onClick={v.openSupport}>
              <Icon name="shield" />
              {tr('console.school.view.support_session')}</button>
          )}
          {v.menuItems.length > 0 && (
            <MenuButton label={tr('console.school.view.more')} chevron open={v.menu} onOpenChange={v.setMenu} menuLabel={tr('console.school.view.school_actions')}>
              {v.menuItems.map((m: any) => (
                <button key={m.label} role="menuitem" onClick={() => { v.setMenu(false); m.run(); }}>
                  {m.label}
                </button>
              ))}
            </MenuButton>
          )}
          </div>
        </header>
        <Segmented label={tr('console.school.view.school')} className="rise" value={v.tab} onChange={v.pickTab} options={v.tabs.map((t: any) => ({ value: t.key, label: t.n }))} style={{ "--d": ".1s", alignSelf: "flex-start", maxWidth: "100%", overflowX: "auto" } as CSSProperties} />
        {v.tab !== "overview" && v.extra}
        {v.tab === "overview" && (
          <section className="grid" data-even="">
            {v.golive}
            <div className="s7" style={{ display: "flex", flexDirection: "column", gap: "16px", minWidth: "0" } as CSSProperties}>
            <div className="card rise" style={{ "--d": ".15s" } as CSSProperties} aria-labelledby="prov">
              <div className="ch">
                <h2 id="prov">{v.provTitle}</h2>
                {v.folded && (
                  <button className="btn sm" onClick={v.showSteps}>
                    {tr('console.school.view.show_the_steps')}</button>
                )}
                {!v.folded && v.hideSteps && (
                  <button className="btn sm" onClick={v.hideSteps}>
                    {tr('console.school.view.fold')}</button>
                )}
                {v.canRetry && (
                  <button className="btn pri sm" onClick={v.retry} disabled={v.busy}>
                    <Icon name="undo" />
                    {tr('console.school.view.retry_step')}{' '}{v.failedNo}
                  </button>
                )}
                {v.canSkip && (
                  <button className="btn sm" onClick={v.skip} disabled={v.busy}>
                    {tr('console.school.view.skip_this_step')}</button>
                )}
              </div>
              {v.folded && <div className="help" style={{ marginTop: "12px" } as CSSProperties}>{v.setupLine}{tr('console.school.view.every_step_finished')}</div>}
              {!v.folded && v.steps.length === 0 && <div style={{ marginTop: "12px" } as CSSProperties}><EmptyNote icon="setup" title={tr('console.school.view.no_setup_run_recorded')} body={tr('console.school.view.schools_onboarded_through_the_console')} /></div>}
              {!v.folded && (
              <>
              <div className="steps">
                {v.steps.map((s: any, $i: number) => (
                  <Fragment key={$i}>
                    <div className={`stp ${s.cls ?? ""}`}>
                      <span className="dot">
                        {s.ok && (
                          <Icon name="check" size={16} />
                        )}
                        {s.bad && (
                          <Icon name="close" size={16} />
                        )}
                        {s.todo && <>{s.num}</>}
                      </span>
                      <div>
                        <b>{s.n}</b>
                        <small>{s.d}</small>
                      </div>
                      <span className="tm">{s.t}</span>
                    </div>
                  </Fragment>
                ))}
              </div>
              <div className="log" data-even-scroll="" aria-live="polite" aria-label={tr('console.school.view.setup_log')}>
                {v.log.map((l: any, $i: number) => (
                  <Fragment key={$i}>
                    <div className="ll">
                      <span className="t">{l.t}</span> <span className={l.c}>{l.m}</span>
                    </div>
                  </Fragment>
                ))}
              </div>
              </>
              )}
            </div>
              <div className="card rise" style={{ "--d": ".3s" } as CSSProperties} aria-labelledby="stores">
                <div className="ch">
                  <h2 id="stores">{tr('console.school.view.app_stores')}</h2>
                  <span className={`chip ${v.checkDone === v.checkTotal && v.checkTotal > 0 ? "g" : "a"}`}>
                    {v.checkDone} {tr('console.school.view.of')}{' '}{v.checkTotal}
                  </span>
                </div>
                <div style={{ marginTop: "8px" } as CSSProperties}>
                  {v.checks.length === 0 && <EmptyNote icon="checkCircle" title={tr('console.school.view.no_checklist_yet')} body={tr('console.school.view.the_store_checklist_is_created')} />}
                  {v.checks.map((c: any) => (
                    <div key={c.key} className="ck" style={{ cursor: "default", alignItems: "center", flexWrap: "wrap" } as CSSProperties}>
                      <i className={c.cls}>
                        {c.cls === "d" && (
                          <Icon name="check" />
                        )}
                        {c.cls === "w" && (
                          <Icon name="time" />
                        )}
                      </i>
                      <span style={{ flex: "1 1 160px", minWidth: 0 } as CSSProperties}>
                        {c.n}
                        {c.who && <small style={{ display: "block", color: "var(--ink3)", font: "600 12px var(--fb)" } as CSSProperties}>{c.who}</small>}
                      </span>
                      <Select compact aria-label={c.n} value={c.state} onChange={c.set} disabled={!v.canWrite} options={v.checkOptions} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="s5" style={{ display: "flex", flexDirection: "column", gap: "16px", minWidth: "0" } as CSSProperties}>
              <div className="tkt rise" style={{ "--d": ".2s" } as CSSProperties}>
                <div className="l">
                  <div className="fd" style={{ fontSize: "22px", letterSpacing: "-.03em" } as CSSProperties}>
                    {tr('console.school.view.tangent')}{' '}{v.planName}
                  </div>
                  {v.invoiceLine && (
                  <div className="tl2">
                    <Icon name="card" />
                    {v.invoiceLine}
                  </div>
                  )}
                  <div className="tl2">
                    <Icon name="fees" />
                    {v.contactLine}
                  </div>
                  {v.canBilling && (
                    <button className="btn sm wht" style={{ alignSelf: "flex-start" } as CSSProperties} onClick={v.openBilling}>
                      {tr('console.school.view.open_in_billing')}</button>
                  )}
                </div>
                <div className="r">
                  <span className={`chip ${v.planChip ?? "a"}`} style={{ alignSelf: "flex-start" } as CSSProperties}>
                    {v.planStatus}
                  </span>
                  <span>{v.yearly}</span>
                  <span>{v.limitStudents} {tr('console.school.view.students')}</span>
                </div>
              </div>
              <div className="card rise" style={{ "--d": ".25s" } as CSSProperties} aria-labelledby="use">
                <div className="ch">
                  <h2 id="use">{tr('console.school.view.usage')}</h2>
                  <span className="chip">{tr('console.school.view.now')}</span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "16px", marginTop: "16px" } as CSSProperties}>
                  <div className="us">
                    <div className="r">
                      {tr('console.school.view.students_2')}<b>{v.studentsText}</b>
                    </div>
                    <div className="bar">
                      <i style={{ width: `${v.u1 ?? ""}%` } as CSSProperties}></i>
                    </div>
                  </div>
                  <div className="us">
                    <div className="r">
                      {tr('console.school.view.file_storage')}<b>{v.storageText}</b>
                    </div>
                    <div className="bar">
                      <i style={{ width: `${v.u2 ?? ""}%` } as CSSProperties}></i>
                    </div>
                  </div>
                  <div className="us">
                    <div className="r">
                      {tr('console.school.view.sms_this_month')}<b className="num">{v.smsText}</b>
                    </div>
                    <div className="tk3">
                      {v.sms.map((s: any, $i: number) => (
                        <Fragment key={$i}>
                          <i className={s.c}></i>
                        </Fragment>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}
      </main>
    </PageScope>
  );
}
