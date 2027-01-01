import type { Metadata } from "next";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import JsonLd from "@/components/JsonLd";
import Link from "next/link";
import { TOOLS_PAGE } from "@/content/assistant-tools";
import { readCampaign } from "@/lib/campaign-rules";
import { SITE_NAME, SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Privacy Policy | PasteAndSave Video Downloader",
  description:
    "How PasteAndSave and its browser extension handle the links you submit, server logs, IP addresses, cookies, analytics and data retention.",
  alternates: { canonical: "/privacy" },
};

const LAST_UPDATED = "January 2, 2027";

function Section({
  title,
  id,
  children,
}: {
  title: string;
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="mt-8">
      <h2 className="text-lg font-semibold text-neutral-900 dark:text-white">
        {title}
      </h2>
      <div className="mt-2 space-y-3 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
        {children}
      </div>
    </section>
  );
}

export default function PrivacyPage() {
  // Whether the Status compressor asks visitors to share our video first
  // (docs/sri-lanka-campaign.md). The admin panel switches that on and off.
  const asksToShare = readCampaign().on;

  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebPage",
          name: "Privacy Policy",
          description:
            "How PasteAndSave and its browser extension handle submitted links, server logs, IP addresses, cookies, analytics and data retention.",
          url: `${SITE_URL.replace(/\/$/, "")}/privacy`,
          isPartOf: {
            "@type": "WebSite",
            name: SITE_NAME,
            url: SITE_URL,
          },
        }}
      />
      <Header />
      <main className="mx-auto max-w-3xl px-4 py-12 sm:py-16">
        <h1 className="font-display text-2xl font-extrabold text-neutral-900 sm:text-3xl dark:text-white">
          Privacy Policy
        </h1>
        <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">
          Last updated: {LAST_UPDATED}
        </p>

        <Section title="The short version">
          <p>
            {SITE_NAME} has no accounts, so there is nothing to sign up for and
            no profile attached to what you download. Downloading is done by our
            server, not inside your browser, which means the link you paste is
            sent to us and the file passes through our machine on its way to
            you. We keep the file only as long as the download takes.
          </p>
        </Section>

        <Section title="Links you submit">
          <p>
            When you paste a link, it is sent to our server so the video can be
            looked up and fetched. We do not store a permanent record of the
            links people submit. A recent lookup is held in memory for about ten
            minutes so that pasting the same link again is fast, after which it
            is discarded.
          </p>
          <p>
            We do not sign in to any platform on your behalf and never ask for
            your social media password. Anything that requires a login to view
            cannot be downloaded here.
          </p>
        </Section>

        <Section title="The downloaded file">
          <p>
            The file is written to a temporary folder on the server, streamed to
            your browser, and then deleted. Files left behind by a failed or
            abandoned download are removed automatically, and nothing is kept
            for longer than about fifteen minutes. We do not keep copies, and we
            do not inspect the contents of what you download.
          </p>
        </Section>

        <Section title="Stickers and clips sent on WhatsApp">
          <p>
            When you ask for a sticker or a Status clip on WhatsApp, the finished file, and the caption if you wrote
            one, wait on our server under a code that works once. We delete them once they are delivered, or after about
            an hour if the code is never sent.
          </p>
          <p>
            When you send the code, our WhatsApp number sees your phone number and your message, like anyone you chat
            with. Stickers are posted in our group, where other members can see them. Status clips are sent only in a
            private chat. The messages stay in WhatsApp on our side too. WhatsApp protects every chat with keys, and the
            ones for our chat with you stay on our server, filed under your number, for as long as we use this
            connection.
          </p>
          {asksToShare && (
            <p>
              In some countries, the Status compressor page first asks you to share a video of ours. If you ask for that
              video on WhatsApp, we see your number and your message in the same way, and use them only to send it to you.
              Each person can get it a few times a day, so our server counts that by number and forgets the count after a
              day. If you share it straight from the page, we do not see your number. We cannot see your Status either way.
              The page only checks that you got the video and that there was time to post it.
            </p>
          )}
        </Section>

        <Section title="Server logs and IP addresses">
          <p>
            Like any web server, ours records requests. Your IP address is used
            to apply rate limits, which is what stops one person from
            overwhelming the service for everyone else. Error logs record the
            website a request was aimed at and what went wrong, so problems can
            be diagnosed.
          </p>
          {asksToShare && (
            <p>
              Your IP address also tells our server which country you are in. That
              decides whether the Status compressor page asks you to share our
              video first. We look it up in a list on our own server and do not
              keep the answer.
            </p>
          )}
          <p>
            Logs are kept only for operating and troubleshooting the service,
            and are not used to build a profile of you or sold to anyone.
          </p>
        </Section>

        <Section title="Proxy providers">
          <p>
            Some sites block requests coming from data centres. For those, our
            server routes the request through a third party residential proxy
            provider so the download can complete. The proxy sees the address of
            the media being fetched, as any network provider in the path would.
            It does not receive your IP address, because the request is made by
            our server rather than by your browser.
          </p>
        </Section>

        <Section title="The browser extension">
          <p>
            The {SITE_NAME} extension for Chrome and Firefox has no account and
            contains no analytics or tracking. To list the video and audio on
            the page you are on, it looks at the media files that page loads.
            That happens inside your browser, and the list is kept only while
            the tab is open. It is never sent to us.
          </p>
          <p>
            When you choose to save something through {SITE_NAME}, with the
            Download now button, the toolbar button, the right click menu or
            the keyboard shortcut, the extension sends the address of that
            video or page to our server, the same as pasting it on this site.
            Everything above about links you submit then applies. Files you
            save directly go from the website that hosts them straight to your
            downloads folder, without passing through us.
          </p>
          <p>
            Your extension settings (the minimum file size, the sites you
            switched it off for, and the site address) are stored by your
            browser, and synced between your own browsers if you have browser
            sync turned on. We do not sell or share any of this, and it is
            never used for advertising.
          </p>
        </Section>

        <Section title="Tools for AI assistants">
          <p>
            Assistants such as Claude can ask this site questions through{" "}
            <Link href={TOOLS_PAGE} className="underline">
              our tools for assistants
            </Link>
            . The tools give out public information only: facts about the
            service, which sites are supported, whether downloads are working
            and the text of our pages.
          </p>
          <p>
            The assistant sends us the question it puts to the tool, such as
            the name of a website. We do not receive your name, your account or
            the rest of your chat. The question is answered and not written
            down. The server log keeps the time, the internet address the
            request came from, which is often the assistant&apos;s and not
            yours, and the name of the program that asked. We use those lines
            to keep the service running, we do not share or sell them, and they
            are deleted after about two weeks.
          </p>
        </Section>

        <Section title="Cookies and local storage">
          <p>
            We do not use tracking cookies. Your browser stores a small amount
            of information locally to remember your choices, such as light or
            dark mode and whether you have accepted the terms notice. That stays
            on your device.
          </p>
          {asksToShare && (
            <p>
              When the Status compressor page asks you to share our video, it
              sets a few cookies. One holds a random number for two days, so the
              page knows which step you are at. One keeps the language you picked
              there, also for two days. When you go on, one remembers that for up
              to a year, so you are not asked again. If you came by the link under
              our video, one can remember that for 30 days, so your visit is
              counted once. None of them says who you are.
            </p>
          )}
        </Section>

        <Section title="Analytics and advertising">
          <p>
            We use Google Analytics to understand which pages are visited and
            roughly where visitors come from. It sets its own cookies and
            processes data under Google&apos;s privacy policy. The site also
            displays advertising from Adsterra. Banners and native ads load in
            frames that cannot read this site&apos;s pages or your downloads. The
            Social Bar, small ads that float at the edge of the screen, runs on
            the page itself. Adsterra may set its own cookies and processes data
            under{" "}
            <a
              href="https://adsterra.com/privacy-policy/"
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
            >
              its privacy policy
            </a>
            .
          </p>
          <p>
            You can block analytics and advertising with any standard browser
            content blocker, and the downloader will keep working.
          </p>
        </Section>

        <Section title="Data retention in summary">
          <ul className="list-disc space-y-1 pl-5">
            <li>Submitted links: cached in memory for about ten minutes.</li>
            <li>Downloaded files: deleted after delivery, within fifteen minutes at most.</li>
            <li>Stickers and clips waiting for WhatsApp: deleted after delivery, or after about an hour.</li>
            {asksToShare && (
              <li>Your steps when we ask you to share our video: two days, then only as a count.</li>
            )}
            <li>The keys of your WhatsApp chat with us: as long as we use this connection.</li>
            <li>Server and error logs: kept for operating the service.</li>
            <li>Questions from AI assistants: answered and not stored.</li>
            <li>Accounts, download history, payment details: none, because there are none.</li>
          </ul>
        </Section>

        <Section title="Your choices">
          <p>
            Because there is no account and no stored history, there is no
            profile to export or delete. If you believe a specific log entry
            relates to you and you want it removed, get in touch and we will
            look into it.
          </p>
        </Section>

        <Section title="Children">
          <p>
            This service is not directed at children and we do not knowingly
            collect information from them.
          </p>
        </Section>

        <Section title="Changes">
          <p>
            If this policy changes, the date at the top of the page changes with
            it. Continuing to use the site after a change means the updated
            policy applies.
          </p>
        </Section>

        <Section title="Contact" id="contact">
          <p>
            For any privacy question, or a request about the handling of your
            data, contact us at{" "}
            <a
              href="mailto:sankalpabandara09@gmail.com"
              className="text-violet-600 hover:underline dark:text-violet-400"
            >
              sankalpabandara09@gmail.com
            </a>
            .
          </p>
        </Section>
      </main>
      <Footer />
    </>
  );
}
