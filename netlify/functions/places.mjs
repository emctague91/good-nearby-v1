import { getDatabase } from "@netlify/database";
import { NEARBY_MAX_MILES, REGIONAL_MAX_MILES, ZIP_PATTERN, rankByZip } from "../lib/zip-search.mjs";

const db = getDatabase();

export default async function handler(request) {
  if (request.method !== "GET") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { "content-type": "application/json; charset=utf-8", allow: "GET" },
    });
  }

  try {
    const url = new URL(request.url);
    const category = url.searchParams.get("category")?.trim() || null;
    const categoriesCsv = (url.searchParams.get("categories") || "")
      .split(",").map((value) => value.trim()).filter((value) => /^[A-Z_]+$/.test(value)).join(",") || null;
    const neighborhood = url.searchParams.get("neighborhood")?.trim() || null;
    const query = url.searchParams.get("q")?.trim().toLowerCase() || null;
    const zip = url.searchParams.get("zip")?.trim();
    const requestedLimit = Number(url.searchParams.get("limit") || (zip ? 250 : 50));
    const maxLimit = zip ? 250 : 100;
    const limit = Number.isInteger(requestedLimit) && requestedLimit > 0
      ? Math.min(requestedLimit, maxLimit)
      : (zip ? 250 : 50);
    const requestedOffset = Number(url.searchParams.get("offset") || 0);
    const offset = Number.isInteger(requestedOffset) && requestedOffset >= 0
      ? Math.min(requestedOffset, 100000)
      : 0;

    // Single published place for the detail page, including its source and verification fields.
    const id = url.searchParams.get("id")?.trim();
    if (id !== undefined) {
      if (!id || id.length > 120) return Response.json({ error: "id is required." }, { status: 400 });
      const [place] = await db.sql`
        SELECT
          p.id, p.name, p.category, p.subcategory, p.description,
          p.address, p.city, p.state, p.postal_code, p.managing_authority,
          p.latitude, p.longitude, p.dog_access, p.off_leash,
          p.leash_required, p.access_confidence, p.experience_tags,
          p.current_status, p.status_reason, p.normal_hours, p.seasonal,
          p.source_name, p.source_url, p.source_notes, p.last_verified_at,
          n.name AS neighborhood
        FROM places p
        LEFT JOIN neighborhoods n ON n.id = p.neighborhood_id
        WHERE p.id = ${id} AND p.published = TRUE
      `;
      if (!place) return Response.json({ error: "Place not found." }, { status: 404 });
      return Response.json(
        { data: { ...place, verified: place.access_confidence === "VERIFIED" } },
        { headers: { "cache-control": "public, max-age=30, stale-while-revalidate=60" } },
      );
    }

    if (zip !== undefined && !ZIP_PATTERN.test(zip)) {
      return Response.json({ error: "zip must be a 5-digit ZIP code." }, { status: 400 });
    }

    let center = null;
    if (zip) {
      const [zipRow] = await db.sql`SELECT zip, latitude, longitude FROM zip_centroids WHERE zip = ${zip}`;
      if (!zipRow) {
        return Response.json({
          data: [],
          meta: { count: 0, zip, zip_found: false, limit, offset, has_more: false, message: "That ZIP code isn't in the Good Nearby service area yet." },
        });
      }
      center = { latitude: zipRow.latitude, longitude: zipRow.longitude };
    }

    // Filter and paginate in Postgres before returning results. This prevents
    // category/text searches from silently missing matches beyond an alphabetic
    // first-page cap as the directory grows.
    const rows = await db.sql\`
      SELECT
        p.id, p.name, p.category, p.subcategory, p.description,
        p.address, p.city, p.state, p.postal_code, p.managing_authority,
        p.latitude, p.longitude, p.dog_access, p.off_leash,
        p.leash_required, p.access_confidence, p.experience_tags,
        p.current_status, p.status_reason, p.normal_hours,
        p.seasonal, p.source_name, p.source_url, p.last_verified_at,
        n.name AS neighborhood
      FROM places p
      LEFT JOIN neighborhoods n ON n.id = p.neighborhood_id
      WHERE p.published = TRUE
        AND (\${category}::text IS NULL OR p.category = \${category})
        AND (\${categoriesCsv}::text IS NULL OR p.category = ANY(string_to_array(\${categoriesCsv}, ',')))
        AND (\${neighborhood}::text IS NULL OR n.name = \${neighborhood})
        AND (
          \${query}::text IS NULL
          OR POSITION(
            \${query} IN LOWER(CONCAT_WS(
              ' ', p.name, p.category, p.subcategory, p.description,
              p.address, n.name, array_to_string(p.experience_tags, ' ')
            ))
          ) > 0
        )
      ORDER BY p.name
      LIMIT \${limit + 1} OFFSET \${offset}
    \`;

    const hasMore = rows.length > limit;
    const pageRows = rows.slice(0, limit);
    // Only records reviewed as VERIFIED may be presented as verified dog access.
    const withVerification = pageRows.map((place) => ({ ...place, verified: place.access_confidence === "VERIFIED" }));
    const data = center ? rankByZip(withVerification, zip, center) : withVerification;

    return Response.json({
      data,
      meta: {
        count: data.length,
        limit,
        offset,
        has_more: hasMore,
        ...(center && {
          zip,
          zip_found: true,
          center,
          tiers: { IN: "same ZIP code", NEARBY: `within ${NEARBY_MAX_MILES} mi`, REGIONAL: `${NEARBY_MAX_MILES}–${REGIONAL_MAX_MILES} mi` },
        }),
      },
    }, {
      headers: {
        "cache-control": "public, max-age=30, stale-while-revalidate=60",
      },
    });
  } catch (error) {
    console.error("Good Nearby places API error:", error);
    return Response.json({ error: "Unable to load places right now." }, { status: 500 });
  }
}

export const config = { path: "/api/places" };
