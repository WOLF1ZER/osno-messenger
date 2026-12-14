import LegalPage, { B, H, Mail, P, UL } from "./LegalPage";
import { LEGAL } from "../../lib/legal";

/** Public Terms of Service (/terms). */
const Terms = () => (
  <LegalPage title="Terms of Service">
    <P>
      These terms are an agreement between you and <B>{LEGAL.operator}</B> (&ldquo;we&rdquo;), who runs {LEGAL.appName}. By creating an account
      or using {LEGAL.appName}, you accept them. Please also read our <a href="/privacy" className="text-white underline underline-offset-2">Privacy Policy</a>.
    </P>

    <H>Who can use {LEGAL.appName}</H>
    <P>You must be at least {LEGAL.minimumAge} years old and allowed to use the service under the laws that apply to you.</P>

    <H>Your account</H>
    <UL
      items={[
        <>Give correct information and keep your password, two-step login and devices secure. You are responsible for what happens in your account.</>,
        <><B>Keep your recovery key safe.</B> Your messages are end-to-end encrypted; we do not have your keys. If you lose your recovery key and all your devices, <B>we cannot recover your messages</B>.</>,
        <>Usernames that impersonate others or are offensive may be changed or removed.</>,
      ]}
    />

    <H>Acceptable use</H>
    <P>You must not use {LEGAL.appName} to:</P>
    <UL
      items={[
        <>break the law, or share illegal content — in particular any content that sexually exploits children;</>,
        <>harass, threaten, bully or incite violence or hatred against others;</>,
        <>send spam, scams, phishing or malware;</>,
        <>impersonate others, or violate anyone&apos;s privacy, copyright or other rights;</>,
        <>attack, overload, reverse-engineer for abuse, or try to get around the security of the service or other users&apos; accounts.</>,
      ]}
    />

    <H>Encryption and our role</H>
    <P>
      Because content is end-to-end encrypted, we cannot see or moderate messages ourselves. You can block anyone at any time. To report
      abuse, write to <Mail to={LEGAL.supportEmail} /> and include the messages you want to report (you can forward or copy them). We may act
      on reports and on information we do have (such as account and usage data), for example by limiting or closing accounts.
    </P>

    <H>Your content</H>
    <P>
      You own what you send. You give us only the permission we need to store and deliver it — in encrypted form — to the people you send
      it to. You are responsible for having the right to share it.
    </P>

    <H>Suspension and closing accounts</H>
    <P>
      We may suspend or close accounts that break these terms or the law, or to protect users or the service. You can stop using{" "}
      {LEGAL.appName} at any time and delete your account in Profile → Delete account (or ask us at <Mail to={LEGAL.contactEmail} />).
    </P>

    <H>The service</H>
    <P>
      {LEGAL.appName} is provided free of charge and &ldquo;as is&rdquo;. We work to keep it available and secure, but we cannot promise it will
      always be uninterrupted or error-free, and we may change or end features. Important changes will be announced in the app.
    </P>

    <H>Liability</H>
    <P>
      To the extent permitted by law, we are not liable for indirect or consequential damages, or for loss of data you could not decrypt
      because keys were lost. Nothing in these terms limits liability that cannot be limited by law, or your statutory rights as a consumer.
    </P>

    <H>Other services</H>
    <P>Sign-in with Google or Apple and links to other websites are governed by those providers&apos; own terms.</P>

    <H>Changes to these terms</H>
    <P>We may update these terms. We will change the date above and tell you in the app about important changes. If you keep using {LEGAL.appName}, the new terms apply.</P>

    <H>Law</H>
    <P>These terms are governed by the laws of {LEGAL.country}, without affecting mandatory consumer protection laws of the country where you live.</P>

    <H>Contact</H>
    <P>
      {LEGAL.operator}, {LEGAL.address} · <Mail to={LEGAL.supportEmail} />
    </P>
  </LegalPage>
);

export default Terms;
