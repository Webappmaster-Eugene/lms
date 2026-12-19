import type { APIRoute } from 'astro'

import { SITE_URL } from '../config'
import { PUBLIC_PAGES } from '../seo/public-pages'

export const GET: APIRoute = () => {
  const urls = Array.from(PUBLIC_PAGES,
    ([path, lastmod]) => `  <url>\n    <loc>${new URL(path, SITE_URL).href}</loc>\n    <lastmod>${lastmod}</lastmod>\n  </url>`,
  ).join('\n')

  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
    { headers: { 'Content-Type': 'application/xml; charset=utf-8' } },
  )
}
