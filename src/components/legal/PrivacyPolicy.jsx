import LegalPage, { B, H, Mail, P, UL } from "./LegalPage";
import { LEGAL } from "../../lib/legal";

/** Public Privacy Policy (/privacy). Text matches what OSNO actually stores — keep it in sync. */
const PrivacyPolicy = () => (
  <LegalPage title="Privacy Policy">
    <P>
      This policy explains what {LEGAL.appName} (&ldquo;we&rdquo;) stores about you, why, and what we can never see. {LEGAL.appName} is run by{" "}
      <B>{LEGAL.operator}</B>, {LEGAL.address}, who is responsible for your data (the &ldquo;controller&rdquo;). Contact:{" "}
      <Mail to={LEGAL.contactEmail} />.
    </P>

    <H>In short</H>
    <UL
      items={[
        <>Your messages, photos, files, voice messages, video circles, link previews and calls are <B>end-to-end encrypted</B>: they are locked on your device and only the people in the chat can unlock them. We cannot read, hear or see them.</>,
        <>We store only what is needed to run the service, mostly in encrypted form.</>,
        <>No ads, no tracking, no analytics tools, no selling or sharing of your data for marketing.</>,
      ]}
    />

    <H>What we store</H>
    <P><B>Account</B></P>
    <UL
      items={[
        <>Email address, and your password in a protected (hashed) form — or, if you sign in with Google or Apple, the email and name they provide.</>,
        <>Username, display name and profile photo. These are visible to other signed-in users so they can find you.</>,
        <>Privacy settings (e.g. whether you show your last seen or send read receipts) and two-step login settings.</>,
      ]}
    />
    <P><B>Encrypted data we cannot read</B></P>
    <UL
      items={[
        <>Message contents, file names, files, voice and video messages, link previews and call encryption keys — stored only as encrypted data.</>,
        <>Your public encryption keys (used by others to encrypt messages for you) and an <B>encrypted backup of your private keys</B>. The backup can only be opened with your recovery key, which we never receive.</>,
      ]}
    />
    <P><B>Information needed to deliver messages and calls (metadata)</B></P>
    <UL
      items={[
        <>Which chats and groups you are in, who sent each message and when, message type, reactions, and — if you turned them on — read receipts.</>,
        <>Group names and group photos.</>,
        <>Call records: who called whom, when, and how long.</>,
        <>Last seen time (unless you turned it off). Online status is shown live only to people you share a chat with and is not stored.</>,
      ]}
    />
    <P><B>Devices and security</B></P>
    <UL
      items={[
        <>For each login: device / browser type, IP address and times, so you can see and sign out your devices and we can protect accounts.</>,
        <>If you allow notifications: a push address for your device. Notifications contain no message content (&ldquo;🔒 New message&rdquo;).</>,
      ]}
    />
    <P><B>Link previews</B></P>
    <P>
      When you send a link (and link previews are on), our server fetches that page once to build the preview and keeps nothing. The
      preview is then sent encrypted, so the people you write to never contact the website. You can turn this off in Profile → Privacy.
    </P>

    <H>Why we use it</H>
    <UL
      items={[
        <><B>To provide the service</B> you signed up for (contract): accounts, delivering messages and calls, syncing your devices.</>,
        <><B>To keep it secure</B> (legitimate interest): preventing abuse, protecting accounts, showing you your active devices.</>,
        <><B>With your consent</B>: notifications and optional features such as link previews. You can withdraw consent at any time in the app.</>,
      ]}
    />

    <H>Service providers</H>
    <P>We use these providers to run {LEGAL.appName}. They process data only on our behalf:</P>
    <UL
      items={[
        <><B>Supabase</B> — database, sign-in, file storage and server functions.</>,
        <><B>Vercel</B> — hosting of the website / app.</>,
        <><B>LiveKit</B> — relays calls. Call audio and video are end-to-end encrypted, so LiveKit only passes on encrypted data.</>,
        <><B>Google / Apple</B> — only if you choose to sign in with them.</>,
        <><B>Apple, Google, Mozilla push services</B> — deliver notifications to your device (no message content).</>,
      ]}
    />
    <P>
      Some providers may process data outside your country (for example in the EU or the USA). Where required, transfers are protected
      by the providers&apos; data processing agreements and standard contractual clauses.
    </P>

    <H>How long we keep it</H>
    <UL
      items={[
        <>Account data: until you delete your account.</>,
        <>Encrypted messages and files: until they are deleted (by you, by clearing the chat, or after 24 hours in private-mode chats).</>,
        <>Records of deleted messages: removed within 1 day. Call history: removed after 90 days.</>,
        <>Login sessions: while you are logged in on that device.</>,
        <>Our providers may keep backups for a short, limited time.</>,
      ]}
    />

    <H>Your rights</H>
    <P>
      You can ask to access, correct, export or delete your data, to restrict or object to its use, and you can complain to your data
      protection authority. Many things you can do yourself in the app (profile, privacy settings, devices, deleting messages). You can
      delete your account at any time in <B>Profile → Delete account</B>; this removes your profile, keys, one-to-one chats and the
      messages and files you sent. If you can&apos;t sign in anymore, or for any other request, write to <Mail to={LEGAL.contactEmail} />; we
      answer within 30 days.
    </P>
    <P>
      Because messages are end-to-end encrypted, we cannot hand over or restore their contents — not to you, and not to anyone else.
    </P>

    <H>Security</H>
    <P>
      End-to-end encryption of content and calls, encrypted key backups, optional two-step login, strict access rules on our database,
      encrypted connections (HTTPS) and minimal storage of metadata. No system is perfect; if we learn of a breach affecting you, we will
      inform you as required by law.
    </P>

    <H>Children</H>
    <P>{LEGAL.appName} is not for children under {LEGAL.minimumAge}. If you believe a child has created an account, contact us and we will delete it.</P>

    <H>Changes</H>
    <P>If we change this policy, we will update the date above and tell you in the app when the change matters.</P>
  </LegalPage>
);

export default PrivacyPolicy;
