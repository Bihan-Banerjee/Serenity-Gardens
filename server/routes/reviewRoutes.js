import express from "express";
import Review from "../models/Review.js";
import { protect } from "../middleware/auth.js";
import {
  getGoogleReviews,
  isGoogleReviewsConfigured,
} from "../utils/googleReviews.js";

const router = express.Router();

const listReviews = async (req, res) => {
  try {
    const reviews = await Review.find()
      .sort({ createdAt: -1 })
      .limit(50)
      .select("name review rating createdAt");
    res.json(reviews);
  } catch (err) {
    console.error("Failed to fetch reviews:", err);
    res.status(500).json({ message: "Failed to fetch reviews" });
  }
};

router.get("/", listReviews);
router.get("/all", listReviews);

/**
 * Reviews from the business's Google listing.
 *
 * Answers 200 in every case, with `configured` saying whether the integration
 * has credentials and `reviews` holding what was found. The reviews page falls
 * back to its own built-in testimonials when this comes back empty, so a
 * missing approval, a revoked token or a Google outage all read the same way
 * to the client: nothing to show, carry on.
 */
router.get("/google", async (req, res) => {
  const configured = isGoogleReviewsConfigured();

  if (!configured) {
    return res.json({ configured: false, reviews: [] });
  }

  const reviews = await getGoogleReviews();

  res.json({
    configured: true,
    available: reviews !== null,
    reviews: reviews ?? [],
  });
});

router.post("/submit", protect, async (req, res) => {
  const { name, review, rating } = req.body;

  if (typeof name !== "string" || typeof review !== "string") {
    return res.status(400).json({ message: "Name and review required" });
  }

  const trimmedName = name.trim();
  const trimmedReview = review.trim();

  if (!trimmedName || !trimmedReview) {
    return res.status(400).json({ message: "Name and review required" });
  }

  if (trimmedName.length > 100 || trimmedReview.length > 2000) {
    return res.status(400).json({ message: "Name or review is too long" });
  }

  let parsedRating = 5;

  if (rating !== undefined) {
    parsedRating = Number(rating);
    if (!Number.isInteger(parsedRating) || parsedRating < 1 || parsedRating > 5) {
      return res.status(400).json({ message: "Rating must be between 1 and 5" });
    }
  }

  try {
    await Review.create({
      name: trimmedName,
      email: req.user.email,
      review: trimmedReview,
      rating: parsedRating,
    });

    res.status(201).json({ message: "Review submitted successfully" });
  } catch (err) {
    console.error("Failed to submit review:", err);
    res.status(500).json({ message: "Failed to submit review" });
  }
});

export default router;
