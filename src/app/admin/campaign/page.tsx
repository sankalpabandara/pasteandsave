import type { Metadata } from "next";
import CampaignEditor from "@/components/admin/CampaignEditor";
import { CopyLink, Switch } from "@/components/admin/CampaignButtons";
import { CAMPAIGN_WORDS, EDITABLE_WORDS, FILM_CAPTION, FILM_MESSAGE } from "@/content/campaign";
import { STATUS_VIDEO_PATH } from "@/content/status-video-guide";
import { campaignFilms, campaignName, campaignStanding, previewToken } from "@/lib/campaign";
import { CAMPAIGN_LIMITS, readCampaign, type CampaignSettings, type OpenBecause } from "@/lib/campaign-rules";
import { countVisits } from "@/lib/campaign-store";
import { periodOf, rangeFrom } from "@/lib/day-range";
import { SITE_URL } from "@/lib/site";
import { stickerStoreDir } from "@/lib/sticker-codes";
import AdminShell from "../AdminShell";
import { num, pct, plural } from "../format";
import { openPage } from "../load";
import { Bar, Empty, Panel, State } from "../ui";

export const metadata: Metadata = {
  title: "Admin campaign",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const country = new Intl.DisplayNames(["en"], { type: "region" });

/** How the campaign stands, in one sentence. */
function standing(because: OpenBecause | null, settings: CampaignSettings, when: (ms: number) => string): [Parameters<typeof State>[0]["kind"], string] {
  const open = "Everybody gets the compressor straight away";
  switch (because) {
    case "off":
      return ["off", `Off. ${open}.`];
    case "early":
      return ["watch", `On, and begins ${when(settings.from!)}. ${open} until then.`];
    case "over":
      return ["off", `Over since ${when(settings.until!)}. ${open}.`];
    case "secret":
      return ["problem", `On, but not running: the server has no secret to sign with. ${open}.`];
    case "film":
      return ["problem", `On, but not running: the film ${settings.film} cannot be used. ${open}.`];
    default:
      return ["good", `Running. The compressor is locked for new visitors from ${settings.countries.map((c) => country.of(c) ?? c).join(", ")}.`];
  }
}

/** Where people get the film right now. */
function filmFrom(side: { bot: boolean; films: number }, settings: CampaignSettings): string {
  const page = "People share the film straight from the page";
  if (!settings.chat) return `${page}, as set below.`;
  if (!side.bot) return `Our WhatsApp is not connected. ${page} until it is back.`;
  if (side.films >= settings.filmsPerDay) return `Today's ${num(settings.filmsPerDay)} films are used up. ${page} until some of them are a day old.`;
  return `Our WhatsApp is connected and sends the film. ${num(side.films)} of ${num(settings.filmsPerDay)} sent in the last 24 hours.`;
}

type Props = { searchParams: Promise<{ [key: string]: string | string[] | undefined }> };

export default async function CampaignPage({ searchParams }: Props) {
  const { now, tz } = await openPage();
  const range = rangeFrom((await searchParams).range);
  const settings = readCampaign();
  const side = await campaignStanding(settings, now);
  const counts = await countVisits(stickerStoreDir(), campaignName(settings), periodOf(range, tz, now).since);
  const moment = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: tz });
  const [kind, sentence] = standing(side.because, settings, (ms) => moment.format(ms));
  const preview = (which: "act" | "live") => `${STATUS_VIDEO_PATH}?preview=${previewToken(which)}`;

  const steps: { label: string; visits: number; note?: string }[] = [
    { label: "Saw the campaign", visits: counts.shown },
    { label: "Got a code to send us", visits: counts.issued },
    { label: "Tapped the button that opens WhatsApp", visits: counts.tapped },
    { label: "Sent us the code", visits: counts.received },
    { label: "WhatsApp took the film from us", visits: counts.sent },
    { label: "The film reached the phone", visits: counts.delivered, note: "A phone that is off or hides it can be missing here." },
    { label: "Took the film straight from the page", visits: counts.direct },
    { label: "Shared it and got to the compressor", visits: counts.shared, note: "The film reached them and there was time to post it. WhatsApp does not tell anybody what is on a Status." },
    { label: "Opened a video of their own", visits: counts.opened },
    { label: "Finished a clip of their own", visits: counts.made },
  ];

  return (
    <AdminShell
      page="campaign"
      title="Status compressor campaign"
      now={now}
      tz={tz}
      range={range}
      counted="A visit is one browser, known by a cookie for two days. No address or phone number is kept with it."
    >
      <Panel title="Right now" className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <p className="max-w-[60ch]">
            <State kind={kind}>{sentence}</State>
          </p>
          <Switch on={settings.on} />
        </div>
        <p className="mt-3 text-[var(--a-soft)]">
          {filmFrom(side, settings)}
        </p>
        {side.secret ? (
          <ul className="mt-4 grid gap-x-8 gap-y-3 border-t border-[var(--a-line)] pt-4 sm:grid-cols-2">
            <li>
              <span className="flex min-h-9 items-center">
                <a className="a-link" href={preview("act")} target="_blank">
                  Look at it without WhatsApp
                </a>
              </span>
              <p className="text-[0.8125rem] text-[var(--a-muted)]">The steps move on by themselves. Nothing is sent.</p>
            </li>
            <li>
              <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <a className="a-link" href={preview("live")} target="_blank">
                  Try it with your own WhatsApp
                </a>
                <CopyLink link={`${SITE_URL.replace(/\/$/, "")}${preview("live")}`} />
              </span>
              <p className="text-[0.8125rem] text-[var(--a-muted)]">
                Best on a phone. You get the real film. Both links work for a day, from any country, and are not counted.
              </p>
            </li>
          </ul>
        ) : (
          <p className="mt-4 text-[var(--a-muted)]">There is no preview without a secret on the server.</p>
        )}
      </Panel>

      <Panel
        title="How far people got"
        note={`Visits that began in this period. Each step counts once a visit. The page was opened with the campaign on it ${num(counts.eligible)} times, reloads included.`}
        className="mt-6"
      >
        {counts.shown === 0 ? (
          <Empty>No visits in this period.</Empty>
        ) : (
          <table className="a-table">
            <thead>
              <tr>
                <th>Step</th>
                <th className="a-num">Visits</th>
                <th className="a-num">Of all who saw it</th>
              </tr>
            </thead>
            <tbody>
              {steps.map((s) => (
                <tr key={s.label}>
                  <td>
                    {s.label}
                    {s.note && <span className="block text-[0.8125rem] text-[var(--a-muted)]">{s.note}</span>}
                    <Bar part={s.visits} whole={counts.shown} />
                  </td>
                  <td className="a-num">{num(s.visits)}</td>
                  <td className="a-num">{pct(s.visits, counts.shown)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {counts.shown > 0 && (
          <p className="mt-4 border-t border-[var(--a-line)] pt-4">
            {counts.received > 0 && `Of the visits that sent us a code, ${pct(counts.sent, counts.received)} got the film. `}
            {plural(counts.again, "visit")} asked for another code. {plural(counts.shown - counts.shared, "visit")}{" "}
            stopped on the way, or can still go on.
          </p>
        )}
        {(settings.referral || counts.referral > 0) && (
          <p className="mt-4 border-t border-[var(--a-line)] pt-4">
            {plural(counts.referral, "new browser")} came by the link in a shared caption.
          </p>
        )}
      </Panel>

      <CampaignEditor
        settings={settings}
        films={campaignFilms()}
        limits={CAMPAIGN_LIMITS}
        texts={{
          caption: FILM_CAPTION,
          message: FILM_MESSAGE,
          words: Object.fromEntries(
            Object.entries(CAMPAIGN_WORDS).map(([lang, words]) => [lang, Object.fromEntries(EDITABLE_WORDS.map((w) => [w, words[w]]))]),
          ),
        }}
      />
    </AdminShell>
  );
}
