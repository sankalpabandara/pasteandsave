import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      // The sticker status is public on purpose (it says only yes or no) and
      // the agent view points to it, so crawlers that obey robots.txt may read
      // it. The longer rule wins for the crawlers that matter.
      allow: ["/", "/api/sticker/status", "/api/status", "/api/facts"],
      disallow: ["/api/", "/admin"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
