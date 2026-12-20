import dotenv from "dotenv";

dotenv.config();

/**
 * Loads configuration and refuses to start without it.
 *
 * This module is imported before the routes so that the check runs first.
 * Without it a missing variable surfaced much further along and much less
 * clearly: no MONGO_URI or JWT_SECRET let the process boot and serve pages
 * while every sign-in failed, and a missing Razorpay key threw from inside
 * node_modules while the router was still being built, so the deploy log
 * showed a stack trace with no indication of which setting was absent.
 */
const REQUIRED = [
  "MONGO_URI",
  "JWT_SECRET",
  "RAZORPAY_KEY_ID",
  "RAZORPAY_KEY_SECRET",
];

const missing = REQUIRED.filter((key) => !process.env[key]);

if (missing.length > 0) {
  console.error(
    `Missing required environment variable${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}`
  );
  process.exit(1);
}
