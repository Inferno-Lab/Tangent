import { useEffect, useRef, useState } from 'react';
import { rollDigits } from '../digits';
import { markStyle } from '../shell/Sidebar';
import { catalogueLanguages, chooseLanguage, currentLanguage, t as tr } from '../i18n';
import { firstName, languageOf } from '@tangent/contracts';

const EYE_ON = 'show';
const EYE_OFF = 'hide';

/** The parts of a failed call the form reads. The API client's error has all of them. */
export interface LoginFailure {
  message: string;
  code?: string;
  fields?: Record<string, string>;
  attemptsLeft?: number;
}

/** Where the code went: shown on the code step so the person knows which phone or inbox to check. */
export interface Challenge { challengeId: string; channel?: 'sms' | 'email' | 'app'; maskedTo?: string; expiresInSeconds?: number; enroll?: { secret: string; uri: string } }

export interface LoginController {
  product: 'admin' | 'console';
  /** The school's own name for the panel and the heading. */
  schoolName: string;
  shortName: string;
  /** The school's brand colour and logo letters, for its mark. */
  color?: string;
  logoText?: string;
  /** The school's logo image, when it has one: shown instead of the letters. */
  logoUrl?: string | null;
  /** The school's privacy notice and grievance officer, behind "Privacy". */
  privacy?: { notice: string; officerName: string; officerEmail: string; officerPhone: string };
  /** Step one. Resolves to the code challenge, or to nothing when the school has two-step sign-in off. */
  submitCredentials: (email: string, password: string) => Promise<Challenge | null>;
  /** Step two. Resolves to the signed-in person's name. */
  submitCode: (challengeId: string, code: string) => Promise<string>;
  /** "Forgot it?": sends a code to the person's phone or email. Without it the link says who can help. */
  resetStart?: (identifier: string) => Promise<Challenge>;
  /** Where the school hands out passwords itself: "Forgot it?" says whom to ask, and no code is sent. */
  askSchool?: string;
  resetFinish?: (challengeId: string, code: string, password: string) => Promise<void>;
  /** Called when the person presses the button on the last step. */
  enter: () => void;
  goName: string;
  initialEmail?: string;
}

const failure = (e: unknown): LoginFailure => (e && typeof e === 'object' && 'message' in e ? (e as LoginFailure) : { message: tr('ui.use_login.something_went_wrong_try_again') });

/** Everything the sign-in page does: the two steps, the errors that shake, and the console's test-track helpers. */
export function useLogin(c: LoginController, themeCls: string) {
  const cons = c.product === 'console';
  const [step, setStep] = useState<'cred' | 'otp' | 'ok'>('cred');
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [email, setEmail] = useState(c.initialEmail ?? '');
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [emErr, setEmErr] = useState('');
  const [pwErr, setPwErr] = useState(false);
  const [pwMsg, setPwMsg] = useState('');
  /** What is wrong with no one field: too many tries, no answer from the school. */
  const [formErr, setFormErr] = useState('');
  const [npErr, setNpErr] = useState('');
  const [shake, setShake] = useState(0);
  const [tries, setTries] = useState(3);
  const [code, setCode] = useState('');
  const [otpErr, setOtpErr] = useState(false);
  const [otpMsg, setOtpMsg] = useState('');
  // The languages this app has words in: the picker offers only those (English until a catalogue arrives).
  const [langs, setLangs] = useState<string[]>(['en']);
  useEffect(() => { void catalogueLanguages().then(setLangs); }, []);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [name, setName] = useState('');
  const [forgotNote, setForgotNote] = useState('');
  const [resetting, setResetting] = useState(false);
  const [newPw, setNewPw] = useState('');
  const enterRef = useRef(c.enter);
  enterRef.current = c.enter;
  // The last step says "Opening…", so it does; the button stays for anyone who wants to skip the wait.
  useEffect(() => { if (step !== 'ok') return; const t = setTimeout(() => enterRef.current(), 1400); return () => clearTimeout(t); }, [step]);

  // On the code step typing always reaches the code, with no click first: a digit, Backspace or a paste made while nothing
  // else takes text (a click on the page, coming back from the inbox in another tab) goes into the code box.
  useEffect(() => {
    if (step !== 'otp') return;
    const box = () => document.querySelector<HTMLInputElement>('.pg-login .otp input');
    const free = () => !(document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement);
    // Focusing the box in the key's own event does not carry the key with it, so the digit is written here.
    const key = (e: KeyboardEvent) => {
      if (!free() || e.ctrlKey || e.metaKey || e.altKey || !(/^\d$/.test(e.key) || e.key === 'Backspace')) return;
      e.preventDefault();
      box()?.focus();
      const v = e.key === 'Backspace' ? codeRef.current.slice(0, -1) : (codeRef.current + e.key).slice(0, 6);
      setCode(v); setOtpErr(false);
      if (v.length === 6 && e.key !== 'Backspace' && !resetting) setTimeout(() => void verifyRef.current(v), 250);
    };
    const paste = (e: ClipboardEvent) => { if (!free()) return; const v = (e.clipboardData?.getData('text') ?? '').replace(/\D/g, '').slice(0, 6); if (v) { e.preventDefault(); box()?.focus(); setCode(v); setOtpErr(false); if (v.length === 6 && !resetting) setTimeout(() => void verifyRef.current(v), 250); } };
    const back = () => { if (free()) box()?.focus(); };
    document.addEventListener('keydown', key);
    document.addEventListener('paste', paste);
    window.addEventListener('focus', back);
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('paste', paste); window.removeEventListener('focus', back); };
  }, [step, resetting]);

  const bad = (fn: () => void) => { fn(); setShake((s) => (s === 1 ? 2 : 1)); setBusy(false); };
  const clear = () => { setEmErr(''); setPwErr(false); setFormErr(''); };

  const next = async () => {
    if (busy) return;
    clear();
    if (!email.trim() || !pw) return bad(() => {
      if (!email.trim()) setEmErr(cons ? tr('ui.use_login.enter_your_tangent_email_to') : tr('ui.use_login.enter_your_email_or_phone'));
      if (!pw) { setPwErr(true); setPwMsg(tr('ui.use_login.enter_your_password_to_continue')); }
    });
    setBusy(true);
    try {
      const res = await c.submitCredentials(email.trim(), pw);
      setBusy(false);
      if (res) { setChallenge(res); setCode(''); setOtpErr(false); setTries(3); setStep('otp'); }
      else { setName(email); setStep('ok'); }
    } catch (e) {
      const f = failure(e);
      bad(() => {
        const { identifier, password } = f.fields ?? {};
        if (identifier) setEmErr(identifier);
        if (password) { setPwErr(true); setPwMsg(f.attemptsLeft !== undefined && f.attemptsLeft <= 2 ? tr('ui.use_login.left', { message: password, attemptsLeft: f.attemptsLeft }) : password); }
        if (!identifier && !password) setFormErr(f.message);
      });
    }
  };

  const forgot = async () => {
    if (c.askSchool !== undefined) { setForgotNote(tr('ui.use_login.ask_the_school', { who: c.askSchool || tr('ui.use_login.the_office') })); return; }
    if (!c.resetStart) { setForgotNote(tr('ui.use_login.ask_a_super_admin_to')); return; }
    clear();
    if (!email.trim()) return bad(() => setEmErr(tr('ui.use_login.type_your_email_or_phone')));
    if (busy) return;
    setBusy(true);
    try {
      const ch = await c.resetStart(email.trim());
      setBusy(false); setChallenge(ch); setCode(''); setNewPw(''); setOtpErr(false); setTries(3); setResetting(true); setStep('otp');
    } catch (e) {
      const f = failure(e);
      bad(() => (f.fields?.identifier ? setEmErr(f.fields.identifier) : setFormErr(f.message)));
    }
  };

  const verifyNow = async (v: string) => {
    if (busy || !challenge) return;
    if (resetting) {
      if (v.length < 6 || newPw.length < 8) return bad(() => {
        if (v.length < 6) { setOtpErr(true); setOtpMsg(tr('ui.use_login.type_the_6_digit_code')); }
        if (newPw.length < 8) setNpErr(tr('ui.use_login.choose_a_password_of_at'));
      });
      setBusy(true);
      try {
        await c.resetFinish!(challenge.challengeId, v, newPw);
        setBusy(false); setResetting(false); setPw(''); setStep('cred');
        setForgotNote(tr('ui.use_login.your_password_is_changed_sign'));
      } catch (e) {
        const f = failure(e);
        bad(() => {
          if (f.fields?.password) { setNpErr(f.fields.password); return; }
          setOtpErr(true); setOtpMsg(f.message); if (f.attemptsLeft !== undefined) setTries(f.attemptsLeft);
        });
      }
      return;
    }
    setBusy(true);
    try {
      setName(await c.submitCode(challenge.challengeId, v));
      setBusy(false);
      setStep('ok');
    } catch (e) {
      const f = failure(e);
      bad(() => { setOtpErr(true); setOtpMsg(f.message); setCode(''); if (f.attemptsLeft !== undefined) setTries(f.attemptsLeft); else if (f.code === 'locked') setTries(0); });
    }
  };

  const verifyRef = useRef(verifyNow);
  const codeRef = useRef(code);
  codeRef.current = code;
  verifyRef.current = verifyNow;

  const boxes = [0, 1, 2, 3, 4, 5].map((i) => ({ v: code[i] || '', c: `${i === code.length && code.length < 6 ? 'cur ' : ''}${i < code.length ? 'f' : ''}` }));

  return {
    themeCls, rmCls: '', isAdmin: !cons, showPw: true, panelCls: cons ? 'cons' : '', shk: shake ? `shk${shake}` : '', nope: '',
    brand: c.schoolName, mark: (c.logoText || c.schoolName.slice(0, 1)).toUpperCase(), markStyle: markStyle(c.color), logoUrl: c.logoUrl ?? null,
    privacyOpen, privacy: c.privacy, togglePrivacy: () => setPrivacyOpen((o) => !o),
    // Tangent's own sign-in (the console, or the admin before a school is known) shows the Tangent icon; a school's shows its initial.
    tangent: c.product === 'console' || c.schoolName === 'Tangent',
    cardA: cons ? tr('ui.use_login.schools_live') : tr('ui.use_login.attendance_today'), aD: rollDigits(cons ? '312' : '94.2'), aU: cons ? '' : '%',
    cardB: cons ? tr('ui.use_login.release_2026_10_3') : tr('ui.use_login.notices_this_month'), bN: cons ? tr('ui.use_login.wave_3') : '28', bU: cons ? tr('ui.use_login.of_6') : '', bChip: cons ? tr('ui.use_login.healthy') : '+6', bChip2: cons ? tr('ui.use_login.141_updated') : tr('ui.use_login.92_have_read'),
    toastT: cons ? tr('ui.use_login.wave_3_passed_every_check') : tr('ui.use_login.attendance_sent_for_8_a'),
    headline: cons ? tr('ui.use_login.run_every_school_from_one') : tr('ui.use_login.everything_the_school_office_needs'),
    subline: cons ? tr('ui.use_login.releases_cells_support_and_billing') : tr('ui.use_login.attendance_notices_and_every'),
    // One language (the console, or an admin with no other catalogue yet) needs no picker.
    langs: langs.length < 2 ? [] : langs.map((code) => ({ n: languageOf(code).own, code, on: code === currentLanguage() ? 'on' : '', pick: () => chooseLanguage(code) })),
    isCred: step === 'cred', isOtp: step === 'otp', isOk: step === 'ok',
    title: cons ? tr('ui.use_login.console_sign_in') : tr('ui.use_login.welcome_back'), sub: cons ? tr('ui.use_login.tangent_team_members_only_every') : tr('ui.use_login.sign_in_to_the_staff', { shortName: c.shortName }), cta: cons ? tr('ui.use_login.continue') : tr('ui.use_login.sign_in'),
    email, onEmail: (e: { target: { value: string } }) => { setEmail(e.target.value); setEmErr(''); setFormErr(''); },
    emailPh: cons ? 'you@tangent.uno' : tr('ui.use_login.your_email_or_phone_number'),
    pw, onPw: (e: { target: { value: string } }) => { setPw(e.target.value); setPwErr(false); setFormErr(''); },
    pwType: show ? 'text' : 'password', eyeD: show ? EYE_OFF : EYE_ON, eyeLabel: show ? tr('ui.use_login.hide_password') : tr('ui.use_login.show_password'), toggleEye: () => setShow((s) => !s),
    emCls: emErr ? 'err shake' : '', emInv: emErr ? 'true' : 'false', emErr: !!emErr, emMsg: emErr, pwCls: pwErr ? 'err shake' : '', pwInv: pwErr ? 'true' : 'false', pwErr, pwMsg,
    forgot: () => void forgot(), forgotNote, isReset: resetting, newPw, onNewPw: (e: { target: { value: string } }) => { setNewPw(e.target.value); setNpErr(''); }, npCls: npErr ? 'err shake' : '', npErr, formErr,
    idLabel: cons ? tr('ui.use_login.tangent_email') : tr('ui.use_login.email_or_phone_number'), idType: cons ? 'email' : 'text',
    busy, notBusy: !busy,
    next: () => void next(),
    otpTitle: challenge?.enroll ? tr('ui.use_login.set_up_your_authenticator') : challenge?.channel === 'app' ? tr('ui.use_login.open_your_authenticator') : tr('ui.use_login.check_your', { channel: challenge?.channel === 'sms' ? 'sms' : 'email' }),
    otpSub: challenge?.enroll
      ? tr('ui.use_login.enroll_sub')
      : challenge?.channel === 'app'
        ? tr('ui.use_login.type_the_6_digit_code_2')
        : tr('ui.use_login.we_sent_a_6_digit', { p0: challenge?.channel === 'sms' ? tr('ui.use_login.by_text_message') : tr('ui.use_login.by_email_channel'), p1: (challenge?.maskedTo ?? email).replace(/ /g, '\u00a0'), p2: Math.max(1, Math.round((challenge?.expiresInSeconds ?? 600) / 60)), p3: resetting ? tr('ui.use_login.type_it_with_your_new_password') : '' }),
    enroll: challenge?.enroll ?? null, back: () => { setStep('cred'); setCode(''); setOtpErr(false); setResetting(false); },
    boxes, code, otpBad: otpErr ? 'bad shake' : '', otpErr, otpMsg, tries,
    onCode: (e: { target: { value: string } }) => {
      const v = e.target.value.replace(/\D/g, '').slice(0, 6);
      setCode(v); setOtpErr(false);
      if (v.length === 6 && !resetting) setTimeout(() => void verifyNow(v), 250);
    },
    verify: () => void verifyNow(code),
    firstName: (name.includes('@') ? name.split(/[@.]/)[0] : firstName(name)) || '', goName: c.goName, enter: c.enter,
  };
}
