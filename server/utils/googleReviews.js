const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const REVIEWS_HOST = "https://businessprofilereviews.googleapis.com/v1alpha";

// Reviews are read on every visit to the reviews page, and the approved quota
// is 300 requests a minute for the whole project, so the result is held for a
// while rather than fetched per visitor. Kept in memory only: Google's terms on
// storing review text are not spelled out in the API documentation, so nothing
// is written to the database.
const CACHE_TTL_MS = 30 * 60 * 1000;

// A failed call is also remembered, briefly, so an outage or a revoked token
// does not turn into one upstream request per page view.
const FAILURE_TTL_MS = 5 * 60 * 1000;

const PAGE_SIZE = 50;
const MAX_PAGES = 4;

const settings = () => ({
  clientId: process.env.GOOGLE_CLIENT_ID,
  clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  refreshToken: process.env.GOOGLE_REFRESH_TOKEN,
  locationId: process.env.GOOGLE_LOCATION_ID,
});

/**
 * Whether the integration has everything it needs.
 *
 * These four are deliberately optional: Google requires an application and an
 * approval before the Reviews API answers at all, so until that lands the
 * server must boot and the site must work without them.
 */
export const isGoogleReviewsConfigured = () =>
  Object.values(settings()).every((value) => typeof value === "string" && value.trim());

let tokenCache = { value: null, expiresAt: 0 };
let reviewCache = { value: null, expiresAt: 0, failed: false };

/**
 * Exchanges the stored refresh token for a short-lived access token.
 *
 * The refresh token is issued once, by the business owner consenting to the
 * business.manage scope, and then lives in the environment. It is never logged
 * and never leaves the server.
 */
const getAccessToken = async () => {
  if (tokenCache.value && Date.now() < tokenCache.expiresAt) {
    return tokenCache.value;
  }

  const { clientId, clientSecret, refreshToken } = settings();

  const response = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!response.ok) {
    // Deliberately does not include the response body: on a bad grant Google
    // echoes parts of the request back.
    throw new Error(`Token request failed with ${response.status}`);
  }

  const data = await response.json();

  if (!data.access_token) {
    throw new Error("Token response contained no access token");
  }

  const lifetime = Number(data.expires_in);
  const safeLifetime = Number.isFinite(lifetime) ? lifetime : 3600;

  tokenCache = {
    value: data.access_token,
    // A minute of headroom, so a token cannot expire mid-request.
    expiresAt: Date.now() + Math.max(safeLifetime - 60, 60) * 1000,
  };

  return tokenCache.value;
};

const STAR_WORDS = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

/**
 * The v1alpha Reviews API returns starRating as an integer, where the older v4
 * API returned a string enum of ONE..FIVE. Both are accepted: v1alpha is still
 * alpha, and the two shapes have already swapped once.
 */
export const normaliseStarRating = (value) => {
  if (typeof value === "number" && Number.isInteger(value)) {
    return value >= 1 && value <= 5 ? value : null;
  }

  if (typeof value === "string") {
    return STAR_WORDS[value.trim().toUpperCase()] ?? null;
  }

  return null;
};

/**
 * Reshapes one upstream review into the shape the site already renders.
 *
 * Returns null for anything the page cannot display. A star-only rating left
 * without text is the common case: Google returns it with no comment, and it
 * would otherwise render as an empty card.
 */
export const normaliseReview = (review) => {
  if (!review || typeof review !== "object") return null;

  const comment = typeof review.comment === "string" ? review.comment.trim() : "";
  if (!comment) return null;

  const rating = normaliseStarRating(review.starRating);
  if (rating === null) return null;

  const displayName =
    typeof review.reviewer?.displayName === "string"
      ? review.reviewer.displayName.trim()
      : "";

  return {
    id: review.reviewId || review.name || null,
    name: displayName || "A Google reviewer",
    review: comment,
    rating,
    createdAt: review.createTime || review.updateTime || null,
    source: "google",
  };
};

const fetchReviewPage = async (accessToken, locationId, pageToken) => {
  const query = new URLSearchParams({
    pageSize: String(PAGE_SIZE),
    orderBy: "updateTime desc",
  });

  if (pageToken) query.set("pageToken", pageToken);

  const response = await fetch(
    `${REVIEWS_HOST}/locations/${encodeURIComponent(locationId)}/reviews?${query}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  if (!response.ok) {
    throw new Error(`Reviews request failed with ${response.status}`);
  }

  return response.json();
};

/**
 * Every review Google holds for the location, newest first.
 *
 * An unverified location answers with an empty list rather than an error, and
 * that is reported as an empty result rather than a failure.
 */
const fetchAllReviews = async () => {
  const { locationId } = settings();
  const accessToken = await getAccessToken();

  const collected = [];
  let pageToken;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const data = await fetchReviewPage(accessToken, locationId, pageToken);
    const batch = Array.isArray(data.reviews) ? data.reviews : [];

    for (const review of batch) {
      const normalised = normaliseReview(review);
      if (normalised) collected.push(normalised);
    }

    pageToken = data.nextPageToken;
    if (!pageToken) break;
  }

  return collected;
};

/**
 * Cached reviews, or null when they could not be fetched.
 *
 * Never throws: the reviews page has its own content to fall back on, so a
 * problem reaching Google must not take the page down with it.
 */
export const getGoogleReviews = async () => {
  if (!isGoogleReviewsConfigured()) return null;

  if (Date.now() < reviewCache.expiresAt) {
    return reviewCache.failed ? null : reviewCache.value;
  }

  try {
    const reviews = await fetchAllReviews();
    reviewCache = { value: reviews, expiresAt: Date.now() + CACHE_TTL_MS, failed: false };
    return reviews;
  } catch (error) {
    console.error("Failed to fetch Google reviews:", error.message);
    reviewCache = { value: null, expiresAt: Date.now() + FAILURE_TTL_MS, failed: true };
    return null;
  }
};

/** Test seam: drops both caches. */
export const resetGoogleReviewCache = () => {
  tokenCache = { value: null, expiresAt: 0 };
  reviewCache = { value: null, expiresAt: 0, failed: false };
};
